import { getDb } from "../database/connection.js";
import { appendAuditLog, createId, getArticle, listRegulatoryItems, listSources, listStories, nowIso } from "../database/repositories.js";
import { DEMO_ORG_ID } from "../demo/sources.js";
import { runSourceIngestion } from "../ingestion/service.js";
import { processArticleIntoIntelligenceAsync } from "../pipeline/orchestrator.js";
import { generateMorningBriefing, type BriefingContent } from "../briefing/generator.js";

export interface ScheduleExecutionSummary {
  readonly scheduleId: string;
  readonly organizationId: string;
  readonly sourcesPolled: number;
  readonly newArticlesIngested: number;
  readonly correctionsApplied: number;
  readonly briefingId: string | null;
  readonly briefingVersion: number | null;
  readonly forwardedAlertsCount: number;
  readonly evidenceTransitionsCount: number;
  readonly urgentTriggered: boolean;
  readonly urgentReasons: string[];
  readonly heldForMorningBriefCount: number;
  readonly telegramStatus: "sent" | "skipped_unconfigured" | "skipped_non_urgent" | "failed";
  readonly telegramError?: string;
}

function formatTelegramDigest(params: {
  scheduleId: string;
  content: BriefingContent;
  version: number;
  forwardedAlerts: Array<{ subject: string; body: string }>;
  evidenceTransitions: Array<{ subject: string; body: string }>;
}): string {
  const { scheduleId, content, version, forwardedAlerts, evidenceTransitions } = params;
  const lines = [
    `SignalBrief [${scheduleId}] v${version} — ${content.organizationName}`,
    content.whatChangedSinceYesterday,
    "",
  ];

  if (forwardedAlerts.length > 0) {
    lines.push("FORWARDED CORRECTION ALERTS:");
    for (const a of forwardedAlerts.slice(0, 3)) {
      lines.push(`- ${a.subject}\n  ${a.body}`);
    }
    lines.push("");
  }

  if (evidenceTransitions.length > 0) {
    lines.push("EVIDENCE STATUS UPDATES:");
    for (const ev of evidenceTransitions.slice(0, 3)) {
      lines.push(`- ${ev.subject}: ${ev.body.slice(0, 220)}`);
    }
    lines.push("");
  }

  if (content.actNow.length > 0) {
    lines.push("ACT NOW:");
    for (const item of content.actNow.slice(0, 3)) {
      lines.push(`- [${item.relevanceScore}/100 | ${item.evidenceLabel}] ${item.title} (${item.recommendedAction})`);
      if (item.whatWouldChangeThis) {
        lines.push(`  What would change this: ${item.whatWouldChangeThis}`);
      }
    }
    lines.push("");
  }

  if (content.regulatoryWatch.length > 0) {
    lines.push("REGULATORY WATCH:");
    for (const r of content.regulatoryWatch.slice(0, 2)) {
      lines.push(`- ${r.title} (${r.evidenceLabel})`);
      if (r.whatWouldChangeThis) {
        lines.push(`  What would change this: ${r.whatWouldChangeThis}`);
      }
    }
    lines.push("");
  }

  if (content.lowConfidenceWatchlist.length > 0) {
    lines.push("WATCHLIST (UNCONFIRMED):");
    for (const w of content.lowConfidenceWatchlist.slice(0, 2)) {
      lines.push(`- ${w.title} (${w.evidenceLabel})`);
      if (w.whatWouldChangeThis) {
        lines.push(`  What would change this: ${w.whatWouldChangeThis}`);
      }
    }
    lines.push("");
  }

  if (content.monitoringGaps.length > 0) {
    lines.push(`MONITORING GAPS (${content.monitoringGaps.length}): ${content.monitoringGaps.map((g) => g.sourceName).slice(0, 3).join(", ")}`);
  }

  return lines.join("\n").slice(0, 3800);
}

function formatUrgentTelegramAlert(params: {
  organizationName: string;
  urgentReasons: readonly string[];
  forwardedAlerts: Array<{ subject: string; body: string }>;
  safetyStories: Array<{ title: string; relevanceScore: number; recommendedAction: string }>;
  nearDeadlines: Array<{ title: string; deadline: string | null; daysRemaining: number | null }>;
}): string {
  const lines = [
    `URGENT SIGNALBRIEF ALERT — ${params.organizationName}`,
    `Triggers: ${params.urgentReasons.join("; ")}`,
    "",
  ];

  for (const a of params.forwardedAlerts.slice(0, 2)) {
    lines.push(`[FORWARDED CORRECTION] ${a.subject}`);
    lines.push(a.body);
    lines.push("");
  }

  for (const s of params.safetyStories.slice(0, 2)) {
    lines.push(`[SAFETY REPORT · ${s.relevanceScore}/100] ${s.title} -> ${s.recommendedAction}`);
  }

  for (const d of params.nearDeadlines.slice(0, 2)) {
    lines.push(`[NEAR DEADLINE · ${d.daysRemaining ?? "?"}d left] ${d.title} (Due: ${d.deadline ?? "verify"})`);
  }

  lines.push("", "All non-urgent developments wait for the 08:00 AM Morning Brief. Reply here to mute/prioritize topics.");
  return lines.join("\n").slice(0, 3800);
}

export async function sendTelegramBotMessage(text: string): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) {
    return { ok: false, error: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured" };
  }
  const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    return { ok: false, error: `Telegram HTTP ${res.status}` };
  }
  return { ok: true };
}

export async function executeScheduledCycle(params: {
  scheduleId: "morning-briefing" | "monitoring-cycle" | "weekly-trend-review" | string;
  organizationId?: string;
}): Promise<ScheduleExecutionSummary> {
  const orgId = params.organizationId ?? DEMO_ORG_ID;
  const db = getDb();
  const ts = nowIso();

  // 1. Poll enabled live public sources (RSS / HTML / PDF) before briefing
  const sources = listSources(db, orgId).filter((s) => s.enabled === 1 && s.is_demo_data === 0);
  let newArticlesIngested = 0;
  let correctionsApplied = 0;
  let llmUsed = 0;
  const MAX_LLM_PER_SCHEDULE = 3;
  const touchedStoryIds = new Set<string>();

  for (const src of sources) {
    try {
      const res = await runSourceIngestion(db, src.id);
      newArticlesIngested += res.insertedCount;
      for (const artId of res.articleIds) {
        const art = getArticle(db, artId);
        if (!art) continue;
        const outcome = await processArticleIntoIntelligenceAsync(db, orgId, art, {
          useLlm: llmUsed < MAX_LLM_PER_SCHEDULE,
        });
        touchedStoryIds.add(outcome.storyId);
        if (outcome.llmEnriched) llmUsed += 1;
        if (outcome.action === "applied_correction") correctionsApplied += 1;
      }
    } catch {
      // Source errors are recorded inside runSourceIngestion; schedule continues transparently
    }
  }

  // 2. Inspect pending forwarded-correction alerts, evidence transitions, safety reports, and near deadlines (<= 7 days)
  const forwardedAlerts = db
    .prepare(
      `SELECT subject, body FROM notification_outbox
       WHERE organization_id = ? AND channel = 'forwarded_correction_alert' AND status = 'pending_approval'
       ORDER BY created_at DESC LIMIT 5`,
    )
    .all(orgId) as Array<{ subject: string; body: string }>;

  const evidenceTransitions = db
    .prepare(
      `SELECT subject, body FROM notification_outbox
       WHERE organization_id = ? AND channel = 'evidence_transition_alert' AND status = 'pending_approval'
       ORDER BY created_at DESC LIMIT 5`,
    )
    .all(orgId) as Array<{ subject: string; body: string }>;

  const allStories = listStories(db, orgId);
  const touchedSafetyStories = allStories
    .filter((s) => s.safety_watch === 1 && (touchedStoryIds.has(s.id) || (newArticlesIngested === 0 && params.scheduleId === "monitoring-cycle" && correctionsApplied === 0 ? false : s.status === "active")))
    .map((s) => ({ title: s.title, relevanceScore: s.relevance_score, recommendedAction: s.recommended_action }));

  const nearDeadlines = listRegulatoryItems(db, orgId)
    .filter((r) => r.document_type !== "withdrawn_superseded" && Boolean(r.comment_deadline))
    .map((r) => {
      const parsed = Date.parse(r.comment_deadline!);
      const daysRemaining = Number.isNaN(parsed) ? null : Math.ceil((parsed - Date.now()) / 86_400_000);
      return { title: r.title, deadline: r.comment_deadline, daysRemaining };
    })
    .filter((r) => r.daysRemaining !== null && r.daysRemaining >= 0 && r.daysRemaining <= 7);

  const urgentReasons: string[] = [];
  if (forwardedAlerts.length > 0) urgentReasons.push(`${forwardedAlerts.length} forwarded correction(s)`);
  if (touchedSafetyStories.length > 0) urgentReasons.push(`${touchedSafetyStories.length} safety report(s)`);
  if (nearDeadlines.length > 0) urgentReasons.push(`${nearDeadlines.length} regulatory deadline(s) within 7 days`);

  const isMonitoringCycle = params.scheduleId === "monitoring-cycle";
  const urgentTriggered = urgentReasons.length > 0;
  const shouldGenerateBrief = !isMonitoringCycle || urgentTriggered;
  const heldForMorningBriefCount =
    isMonitoringCycle && !urgentTriggered && touchedStoryIds.size > 0 ? touchedStoryIds.size : 0;

  let briefingId: string | null = null;
  let briefingVersion: number | null = null;
  let outboundText = "";

  if (shouldGenerateBrief) {
    const brief = generateMorningBriefing(db, orgId, {
      amendmentNote:
        isMonitoringCycle && urgentTriggered
          ? `Urgent monitoring alert (${urgentReasons.join(", ")}).`
          : null,
    });
    briefingId = brief.id;
    briefingVersion = brief.version;
    const content = JSON.parse(brief.content_json) as BriefingContent;
    outboundText = isMonitoringCycle
      ? formatUrgentTelegramAlert({
          organizationName: content.organizationName,
          urgentReasons,
          forwardedAlerts,
          safetyStories: touchedSafetyStories,
          nearDeadlines,
        })
      : formatTelegramDigest({
          scheduleId: params.scheduleId,
          content,
          version: brief.version,
          forwardedAlerts,
          evidenceTransitions,
        });
  }

  // 3. Deliver to Telegram only for Morning/Weekly briefs or urgent monitoring alerts
  let telegramStatus: ScheduleExecutionSummary["telegramStatus"] =
    isMonitoringCycle && !urgentTriggered ? "skipped_non_urgent" : "skipped_unconfigured";
  let telegramError: string | undefined;
  const hasTelegram = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim());

  if (hasTelegram && outboundText.length > 0 && (!isMonitoringCycle || urgentTriggered)) {
    try {
      const tg = await sendTelegramBotMessage(outboundText);
      if (tg.ok) {
        telegramStatus = "sent";
      } else {
        telegramStatus = "failed";
        telegramError = tg.error;
      }
    } catch (err) {
      telegramStatus = "failed";
      telegramError = err instanceof Error ? err.message : String(err);
    }
  }

  if (shouldGenerateBrief && outboundText.length > 0) {
    db.prepare(
      `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      createId("out"),
      orgId,
      briefingId,
      isMonitoringCycle ? "telegram_urgent_alert" : "telegram_digest",
      process.env.TELEGRAM_CHAT_ID?.trim() || "Telegram (unconfigured — configure TELEGRAM_BOT_TOKEN)",
      isMonitoringCycle
        ? `Urgent SignalBrief Alert (${urgentReasons.join(", ")})`
        : `Scheduled ${params.scheduleId} v${briefingVersion ?? 1}`,
      outboundText,
      telegramStatus === "sent" ? "sent" : "pending_approval",
      JSON.stringify({ scheduleId: params.scheduleId, telegramStatus, telegramError, urgentTriggered, urgentReasons }),
      ts,
      ts,
    );
  }

  appendAuditLog(db, {
    actor: `schedule:${params.scheduleId}`,
    event_type: "schedule_executed",
    entity_type: "briefing",
    entity_id: briefingId ?? params.scheduleId,
    details: {
      sourcesPolled: sources.length,
      newArticlesIngested,
      correctionsApplied,
      forwardedAlertsCount: forwardedAlerts.length,
      evidenceTransitionsCount: evidenceTransitions.length,
      urgentTriggered,
      urgentReasons,
      heldForMorningBriefCount,
      telegramStatus,
      telegramError,
    },
    created_at: ts,
  });

  return {
    scheduleId: params.scheduleId,
    organizationId: orgId,
    sourcesPolled: sources.length,
    newArticlesIngested,
    correctionsApplied,
    briefingId,
    briefingVersion,
    forwardedAlertsCount: forwardedAlerts.length,
    evidenceTransitionsCount: evidenceTransitions.length,
    urgentTriggered,
    urgentReasons,
    heldForMorningBriefCount,
    telegramStatus,
    telegramError,
  };
}

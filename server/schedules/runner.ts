import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../database/connection.js";
import {
  appendAuditLog,
  createId,
  getArticle,
  listRegulatoryItems,
  listSources,
  listStories,
  nowIso,
} from "../database/repositories.js";
import { DEMO_ORG_ID } from "../demo/sources.js";
import { runSourceIngestion } from "../ingestion/service.js";
import { processArticleIntoIntelligenceAsync } from "../pipeline/orchestrator.js";
import { generateMorningBriefing, type BriefingContent, type BriefingItem } from "../briefing/generator.js";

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
  readonly digestText: string;
  readonly telegramStatus: "sent" | "handed_to_agent" | "skipped_unconfigured" | "skipped_non_urgent" | "failed";
  readonly telegramError?: string;
}

const DEADLINE_MILESTONE_DAYS = new Set([7, 3, 1]);

function hasSentAlertKey(db: DatabaseSync, alertKey: string): boolean {
  const row = db
    .prepare("SELECT alert_key FROM sent_alert_keys WHERE alert_key = ? LIMIT 1")
    .get(alertKey) as { alert_key: string } | undefined;
  return Boolean(row);
}

function recordSentAlertKey(db: DatabaseSync, alertKey: string, organizationId: string, alertType: string, ts: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO sent_alert_keys (alert_key, organization_id, alert_type, sent_at)
     VALUES (?, ?, ?, ?)`,
  ).run(alertKey, organizationId, alertType, ts);
}

function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "verify notice";
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return isoDate;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(parsed));
}

function extractPrimaryPageRef(relevantSectionsJson: string): string {
  try {
    const sections = JSON.parse(relevantSectionsJson) as Array<{ pageNumber?: number | null; clause?: string | null }>;
    const preferred = sections.find((s) => s.pageNumber === 22) ?? sections.find((s) => typeof s.pageNumber === "number");
    if (!preferred?.pageNumber) return "p.?";
    return `p.${preferred.pageNumber}`;
  } catch {
    return "p.?";
  }
}

export function formatTelegramDigest(params: {
  scheduleId: string;
  content: BriefingContent;
  version: number;
  forwardedAlerts: Array<{ subject: string; body: string }>;
  evidenceTransitions: Array<{ subject: string; body: string }>;
  regMetadataByStoryId?: ReadonlyMap<string, { deadline: string | null; pageRef: string }>;
  droppedCounts?: { rumoursAndHype: number; mutedOrLowRelevance: number; duplicatesCollapsed: number };
  language?: "en" | "hi";
}): string {
  const {
    scheduleId,
    content,
    version,
    forwardedAlerts,
    evidenceTransitions,
    regMetadataByStoryId,
    droppedCounts,
    language = "en",
  } = params;

  const picked: BriefingItem[] = [];
  const seen = new Set<string>();
  const addTopFrom = (pool: readonly BriefingItem[], maxAdd: number) => {
    let added = 0;
    for (const item of pool) {
      if (picked.length >= 3 || added >= maxAdd) break;
      if (seen.has(item.storyId)) continue;
      seen.add(item.storyId);
      picked.push(item);
      added++;
    }
  };

  addTopFrom(content.actNow.filter((i) => i.safetyWatch), 1);
  addTopFrom(content.regulatoryWatch, 1);
  addTopFrom(
    [...content.actNow, ...content.importantDevelopments].sort((a, b) => b.relevanceScore - a.relevanceScore),
    3,
  );

  const dc = content.droppedCounts ?? {
    totalDropped:
      (droppedCounts?.duplicatesCollapsed ?? 0) +
      (droppedCounts?.rumoursAndHype ?? content.lowConfidenceWatchlist.length) +
      (droppedCounts?.mutedOrLowRelevance ?? 0),
    duplicates: droppedCounts?.duplicatesCollapsed ?? 0,
    hype: 0,
    rumours: droppedCounts?.rumoursAndHype ?? content.lowConfidenceWatchlist.length,
    mutedOrLow: droppedCounts?.mutedOrLowRelevance ?? 0,
  };

  if (language === "hi") {
    const hiLines = [
      `SignalBrief [${scheduleId}] v${version} — ${content.organizationName} (हिन्दी सारांश)`,
      `आज के शीर्ष ${picked.length} मुख्य अपडेट (विस्तार के लिए "more" लिखें):`,
      "",
    ];
    if (forwardedAlerts.length > 0) {
      hiLines.push(`आगे भेजे गए संदेश पर सुधार चेतावनी (${forwardedAlerts.length}):`);
      for (const a of forwardedAlerts.slice(0, 2)) {
        hiLines.push(`- ${a.subject}: नया सुधार पुराने आंकड़े को बदलता है।`);
      }
      hiLines.push("");
    }
    picked.forEach((item, idx) => {
      const regMeta = regMetadataByStoryId?.get(item.storyId);
      const tag = item.safetyWatch
        ? "अभी जांचें (सुरक्षा)"
        : regMeta
          ? `अंतिम तिथि ${formatShortDate(regMeta.deadline)} (${regMeta.pageRef})`
          : "बाज़ार/आपूर्ति अपडेट";
      hiLines.push(`${idx + 1}. ${tag}: ${item.title} [${item.evidenceLabel} · ${item.relevanceScore}/100]`);
      if (item.exposureInRupees) {
        hiLines.push(`   अनुमानित वित्तीय प्रभाव: ${item.exposureInRupees}`);
      }
      if (item.whatWouldChangeThis) {
        hiLines.push(`   कब बदलेगा (ओपन लूप): ${item.whatWouldChangeThis}`);
      }
    });
    hiLines.push(
      "",
      `छोड़े गए आइटम: ${dc.totalDropped} (${dc.duplicates} डुप्लीकेट, ${dc.hype} बिना-सबूत दावा, ${dc.rumours + dc.mutedOrLow} अफवाह/म्यूट). कारण जानने हेतु "dropped" लिखें।`,
    );
    return hiLines.join("\n").slice(0, 3800);
  }

  const remainingActive =
    Math.max(0, content.actNow.length + content.importantDevelopments.length + content.regulatoryWatch.length - 3);
  const lines = [
    `SignalBrief [${scheduleId}] v${version} — ${content.organizationName}`,
    `Top 3 items below${remainingActive > 0 ? ` (${remainingActive} more in workspace; reply "more")` : ""}:`,
    "",
  ];

  if (forwardedAlerts.length > 0) {
    lines.push("FORWARDED CORRECTION ALERTS:");
    for (const a of forwardedAlerts.slice(0, 2)) {
      lines.push(`- ${a.subject}\n  ${a.body}`);
    }
    lines.push("");
  }

  if (evidenceTransitions.length > 0) {
    lines.push("EVIDENCE STATUS UPDATES:");
    for (const ev of evidenceTransitions.slice(0, 2)) {
      lines.push(`- ${ev.subject}: ${ev.body.slice(0, 180)}`);
    }
    lines.push("");
  }

  if (picked.length > 0) {
    lines.push("TOP 3 ITEMS:");
    picked.forEach((item, idx) => {
      const regMeta = regMetadataByStoryId?.get(item.storyId);
      const prefix = item.safetyWatch
        ? "Check now"
        : regMeta
          ? `Respond by ${formatShortDate(regMeta.deadline)} (${regMeta.pageRef})`
          : item.recommendedAction === "monitor next notification" || item.evidenceLabel === "Low"
            ? "Price/Signal"
            : "Update";
      lines.push(
        `${idx + 1}. ${prefix}: ${item.title} [${item.evidenceLabel} · ${item.relevanceScore}/100]`,
      );
      lines.push(`   Changed: ${item.development}`);
      lines.push(`   Why & Action: ${item.whyItMatters.split("[Relevance")[0]!.trim()} -> ${item.recommendedAction}`);
      if (item.exposureInRupees) {
        lines.push(`   ${item.exposureInRupees}`);
      }
      if (item.whatWouldChangeThis) {
        lines.push(`   What would change this: ${item.whatWouldChangeThis}`);
      }
    });
    lines.push("");
  }

  lines.push(
    `Dropped: ${dc.totalDropped} items (${dc.duplicates} duplicate(s), ${dc.hype} hype, ${dc.rumours + dc.mutedOrLow} rumour/muted). Gaps: ${content.monitoringGaps.length}. Reply "more", "dropped", or "hindi".`,
  );

  return lines.join("\n").slice(0, 3800);
}

function formatUrgentTelegramAlert(params: {
  organizationName: string;
  urgentReasons: readonly string[];
  forwardedAlerts: Array<{ subject: string; body: string }>;
  safetyStories: Array<{ title: string; relevanceScore: number; recommendedAction: string }>;
  nearDeadlines: Array<{ title: string; deadline: string | null; daysRemaining: number; pageRef: string }>;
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
    lines.push(
      `[DEADLINE IN ${d.daysRemaining}d] ${d.title} (Due: ${formatShortDate(d.deadline)} / ${d.deadline ?? "verify"}, ${d.pageRef})`,
    );
  }

  lines.push("", "All non-urgent updates wait for the 08:00 AM Morning Brief. Reply here to mute/prioritize topics.");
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
  skipDirectTelegramSend?: boolean;
  language?: "en" | "hi";
}): Promise<ScheduleExecutionSummary> {
  const orgId = params.organizationId ?? DEMO_ORG_ID;
  const db = getDb();
  const ts = nowIso();

  // 1. Poll enabled live public sources (RSS / HTML / PDF)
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

  // 2. Gather ONLY un-sent urgent alerts (with persistent dedupe keys in sent_alert_keys)
  const pendingForwardedRows = db
    .prepare(
      `SELECT id, subject, body FROM notification_outbox
       WHERE organization_id = ? AND channel = 'forwarded_correction_alert' AND status = 'pending_approval'
       ORDER BY created_at DESC LIMIT 5`,
    )
    .all(orgId) as Array<{ id: string; subject: string; body: string }>;

  const forwardedAlerts = pendingForwardedRows.filter(
    (row) => !hasSentAlertKey(db, `forwarded_corr:${row.id}`),
  );

  const pendingTransitionRows = db
    .prepare(
      `SELECT id, subject, body FROM notification_outbox
       WHERE organization_id = ? AND channel = 'evidence_transition_alert' AND status = 'pending_approval'
       ORDER BY created_at DESC LIMIT 5`,
    )
    .all(orgId) as Array<{ id: string; subject: string; body: string }>;

  const evidenceTransitions = pendingTransitionRows.filter(
    (row) => !hasSentAlertKey(db, `evidence_trans:${row.id}`),
  );

  // Safety (#11): alert ONLY when that specific safety story was newly ingested or updated in this cycle, and once per update timestamp
  const allStories = listStories(db, orgId);
  const touchedSafetyStories = allStories
    .filter(
      (s) =>
        s.safety_watch === 1 &&
        touchedStoryIds.has(s.id) &&
        !hasSentAlertKey(db, `safety:${s.id}:${s.last_updated_at}`),
    )
    .map((s) => ({
      id: s.id,
      lastUpdatedAt: s.last_updated_at,
      title: s.title,
      relevanceScore: s.relevance_score,
      recommendedAction: s.recommended_action,
    }));

  // Deadlines (#1): notify ONLY at exact 7, 3, or 1 day milestones AND save dedupe key so repeated runs send once
  const regItems = listRegulatoryItems(db, orgId);
  const regMetadataByStoryId = new Map<string, { deadline: string | null; pageRef: string }>();
  const nearDeadlines: Array<{
    id: string;
    title: string;
    deadline: string | null;
    daysRemaining: number;
    pageRef: string;
    alertKey: string;
  }> = [];

  for (const r of regItems) {
    const pageRef = extractPrimaryPageRef(r.relevant_sections_json);
    regMetadataByStoryId.set(r.story_id, { deadline: r.comment_deadline, pageRef });

    if (r.document_type === "withdrawn_superseded" || !r.comment_deadline) continue;
    const parsed = Date.parse(r.comment_deadline);
    if (Number.isNaN(parsed)) continue;
    const daysRemaining = Math.ceil((parsed - Date.now()) / 86_400_000);
    if (!DEADLINE_MILESTONE_DAYS.has(daysRemaining)) continue;

    const alertKey = `deadline:${r.id}:${r.comment_deadline}:d${daysRemaining}`;
    if (!hasSentAlertKey(db, alertKey)) {
      nearDeadlines.push({
        id: r.id,
        title: r.title,
        deadline: r.comment_deadline,
        daysRemaining,
        pageRef,
        alertKey,
      });
    }
  }

  const urgentReasons: string[] = [];
  if (forwardedAlerts.length > 0) urgentReasons.push(`${forwardedAlerts.length} forwarded correction(s)`);
  if (touchedSafetyStories.length > 0) urgentReasons.push(`${touchedSafetyStories.length} new/updated safety report(s)`);
  if (nearDeadlines.length > 0) {
    urgentReasons.push(`${nearDeadlines.length} regulatory deadline milestone(s) (${nearDeadlines.map((d) => `${d.daysRemaining}d`).join(", ")})`);
  }

  const isMonitoringCycle = params.scheduleId === "monitoring-cycle";
  const urgentTriggered = urgentReasons.length > 0;
  const shouldGenerateBrief = !isMonitoringCycle || urgentTriggered;
  const heldForMorningBriefCount =
    isMonitoringCycle && !urgentTriggered && touchedStoryIds.size > 0 ? touchedStoryIds.size : 0;

  let briefingId: string | null = null;
  let briefingVersion: number | null = null;
  let digestText = "";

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
    const totalArticles = allStories.reduce((acc, s) => acc + Math.max(0, 1), 0);
    const hiddenByMute = allStories.filter((s) => s.safety_watch !== 1 && s.category !== "regulation" && s.relevance_score < 15).length;
    const collapsedRow = db
      .prepare(
        `SELECT COUNT(*) AS article_cnt FROM articles a JOIN story_articles sa ON sa.article_id = a.id
         JOIN stories st ON st.id = sa.story_id WHERE st.organization_id = ?`,
      )
      .get(orgId) as { article_cnt: number };
    const duplicatesCollapsed = Math.max(0, (collapsedRow?.article_cnt ?? totalArticles) - allStories.length);

    const userLangRow = db
      .prepare("SELECT u.language FROM users u JOIN organizations o ON o.user_id = u.id WHERE o.id = ? LIMIT 1")
      .get(orgId) as { language?: string } | undefined;
    const effectiveLang: "en" | "hi" =
      params.language === "hi" || userLangRow?.language === "hi" ? "hi" : "en";

    digestText = isMonitoringCycle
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
          regMetadataByStoryId,
          language: effectiveLang,
          droppedCounts: {
            rumoursAndHype: content.lowConfidenceWatchlist.length,
            mutedOrLowRelevance: hiddenByMute + content.emergingSignals.length,
            duplicatesCollapsed,
          },
        });
  }

  // 3. Deliver (either directly via Bot API or handed to eve agent session) and persist sent_alert_keys so alerts never repeat!
  let telegramStatus: ScheduleExecutionSummary["telegramStatus"] =
    isMonitoringCycle && !urgentTriggered ? "skipped_non_urgent" : "skipped_unconfigured";
  let telegramError: string | undefined;
  const hasTelegram = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim());

  if (digestText.length > 0 && (!isMonitoringCycle || urgentTriggered)) {
    if (params.skipDirectTelegramSend) {
      telegramStatus = "handed_to_agent";
    } else if (hasTelegram) {
      try {
        const tg = await sendTelegramBotMessage(digestText);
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

    // Mark sent keys and alert rows delivered so repeated 30-minute ticks never resend the same alert
    if (telegramStatus !== "failed") {
      for (const a of forwardedAlerts) {
        recordSentAlertKey(db, `forwarded_corr:${a.id}`, orgId, "forwarded_correction", ts);
        db.prepare("UPDATE notification_outbox SET status = 'delivered_alert', updated_at = ? WHERE id = ?").run(ts, a.id);
      }
      for (const ev of evidenceTransitions) {
        recordSentAlertKey(db, `evidence_trans:${ev.id}`, orgId, "evidence_transition", ts);
        db.prepare("UPDATE notification_outbox SET status = 'delivered_alert', updated_at = ? WHERE id = ?").run(ts, ev.id);
      }
      for (const s of touchedSafetyStories) {
        recordSentAlertKey(db, `safety:${s.id}:${s.lastUpdatedAt}`, orgId, "safety_report", ts);
      }
      for (const d of nearDeadlines) {
        recordSentAlertKey(db, d.alertKey, orgId, "regulatory_deadline", ts);
      }
    }
  }

  if (shouldGenerateBrief && digestText.length > 0) {
    db.prepare(
      `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      createId("out"),
      orgId,
      briefingId,
      isMonitoringCycle ? "telegram_urgent_alert" : "telegram_digest",
      "Rohan Mehta (Self Digest)",
      isMonitoringCycle
        ? `Urgent SignalBrief Alert (${urgentReasons.join(", ")})`
        : `Scheduled ${params.scheduleId} v${briefingVersion ?? 1}`,
      digestText,
      telegramStatus === "sent" || telegramStatus === "handed_to_agent" ? "delivered_alert" : "pending_approval",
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
    digestText,
    telegramStatus,
    telegramError,
  };
}

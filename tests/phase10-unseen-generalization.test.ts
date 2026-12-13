import { describe, expect, it } from "vitest";
import { openDatabase, resetCachedDb } from "../server/database/connection.js";
import {
  appendAuditLog,
  createId,
  getOrganization,
  getStoryDetail,
  upsertSource,
  listBriefings,
  listStories,
  nowIso,
  upsertOrganization,
  upsertUser,
} from "../server/database/repositories.js";
import { generateMorningBriefing, type BriefingContent } from "../server/briefing/generator.js";
import { applyPlainLanguagePreferenceFeedback } from "../server/corrections/engine.js";
import { seedProfilesAndSources } from "../server/demo/seed.js";
import { DEMO_ORG_ID } from "../server/demo/sources.js";
import { buildManualDocument } from "../server/ingestion/adapters/manual-adapter.js";
import { persistRawDocument } from "../server/ingestion/service.js";
import {
  loadDemoWorkspace,
  processArticleIntoIntelligence,
  simulateEveningVoltaraCorrection,
} from "../server/pipeline/orchestrator.js";
import { executeScheduledCycle } from "../server/schedules/runner.js";

describe("Phase 10: Unseen Entity Generalization, NMC 13% Isolation, Forwarded Share Alerts & Schedules", () => {
  it("clusters unseen Zentrix 11% reports, isolates anonymous lineage, flags headline mismatch, and supersedes 11% with 4% below 2 MWh", async () => {
    const db = openDatabase(":memory:");
    seedProfilesAndSources(db);

    const art1 = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_trade_newsletter",
        url: "https://unseen.example.com/zentrix-morning-1",
        title: "Trade Note: Zentrix LFP cell prices allegedly rising 11% next quarter",
        bodyText:
          "Supply Desk: Unnamed sources familiar with Zentrix Cells distribution say contract LFP pricing could increase 11% in Q1 2027. No official notice has been issued.",
        publishedAt: "2026-12-13T02:00:00.000Z",
      }),
      { isDemoData: false },
    ).article;
    processArticleIntoIntelligence(db, DEMO_ORG_ID, art1);

    const art2 = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_industry_portal",
        url: "https://unseen.example.com/zentrix-morning-2",
        title: "Zentrix confirms 11% LFP cell price hike for Q1 contracts",
        bodyText:
          "Industry Wire: According to unnamed sources, Zentrix is planning an 11% LFP cell increase next quarter. Company representatives did not respond and no formal rate card exists.",
        publishedAt: "2026-12-13T02:30:00.000Z",
      }),
      { isDemoData: false },
    ).article;
    processArticleIntoIntelligence(db, DEMO_ORG_ID, art2);

    const v1 = generateMorningBriefing(db, DEMO_ORG_ID);
    const zentrixMorning = listStories(db, DEMO_ORG_ID).filter((s) =>
      s.title.toLowerCase().includes("zentrix"),
    );
    expect(zentrixMorning).toHaveLength(1);

    const morningDetail = getStoryDetail(db, zentrixMorning[0]!.id)!;
    expect(morningDetail.independenceGroupCount).toBe(1);
    expect(morningDetail.story.evidence_label).toBe("Low");
    expect(morningDetail.story.missing_evidence_json).toContain("Headline asserts confirmation");
    expect(morningDetail.claims.every((c) => c.claim_status !== "confirmed_by_primary_source")).toBe(true);

    // Evening correction revises 11% -> 4% only below 2 MWh
    const art3 = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_voltara_correction",
        url: "https://unseen.example.com/zentrix-correction-4pct",
        title: "Correction Notice: Zentrix LFP price adjustment is 4%, applies only below 2 MWh",
        bodyText:
          "CORRECTION NOTICE: Clarifying earlier trade reports of an 11% hike: Zentrix's revised Q1 2027 schedule is 4% (not 11%) and applies exclusively below 2 MWh per quarter.",
        publishedAt: "2026-12-13T12:30:00.000Z",
      }),
      { isDemoData: false },
    ).article;
    const outcome = processArticleIntoIntelligence(db, DEMO_ORG_ID, art3);
    expect(outcome.action).toBe("applied_correction");
    expect(outcome.storyId).toBe(zentrixMorning[0]!.id);

    const afterDetail = getStoryDetail(db, zentrixMorning[0]!.id)!;
    const superseded = afterDetail.claims.filter((c) => c.claim_status === "superseded");
    const active = afterDetail.claims.filter((c) => c.claim_status !== "superseded");
    expect(superseded).toHaveLength(2);
    expect(active).toHaveLength(1);
    expect(active[0]!.claim_text).toContain("4%");
    expect(active[0]!.claim_text).toContain("2 MWh");
    expect(v1.status).toBe("current");
  });

  it("never collides Voltara NMC 13% with Voltara LFP 3% (no substring match and separate chemistry cluster)", async () => {
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db, { reset: true });
    await simulateEveningVoltaraCorrection(db);

    const lfpStory = listStories(db, DEMO_ORG_ID).find(
      (s) => s.title.toLowerCase().includes("voltara") && s.title.toLowerCase().includes("lfp"),
    )!;
    expect(lfpStory).toBeDefined();

    // Feed an unseen Voltara NMC 13% report
    const nmcArticle = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_industry_portal",
        url: "https://unseen.example.com/voltara-nmc-13pct",
        title: "Voltara NMC 811 cathode cell prices projected to rise 13% in 2027",
        bodyText:
          "Supply bulletin: Voltara's NMC 811 cell line may see a 13% raw-material surcharge due to nickel and cobalt refining tightness next year.",
        publishedAt: "2026-12-13T04:00:00.000Z",
      }),
      { isDemoData: false },
    ).article;

    const outcome = processArticleIntoIntelligence(db, DEMO_ORG_ID, nmcArticle);
    expect(outcome.action).toBe("created_story");
    expect(outcome.storyId).not.toBe(lfpStory.id);

    const nmcDetail = getStoryDetail(db, outcome.storyId)!;
    const nmcVal = JSON.parse(nmcDetail.claims[0]!.value_json) as { percentage?: number; product?: string };
    expect(nmcVal.percentage).toBe(13);
    expect(nmcVal.product).toBe("NMC");

    // Ensure original LFP story stays intact at 3% (<1 MWh)
    const lfpDetail = getStoryDetail(db, lfpStory.id)!;
    const activeLfp = lfpDetail.claims.filter((c) => c.claim_status !== "superseded");
    expect(activeLfp).toHaveLength(1);
    expect(activeLfp[0]!.claim_text).toContain("3%");
    expect(activeLfp[0]!.claim_text).toContain("1 MWh");
  });

  it("generates a forwarded_correction_alert when a previously shared CEO brief contains a superseded claim", async () => {
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db, { reset: true });
    const v1Brief = listBriefings(db, DEMO_ORG_ID)[0]!;

    // Simulate user approving & sending v1 morning brief to CEO before 6 PM correction arrives
    const outId = createId("out");
    const ts = nowIso();
    db.prepare(
      `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
       VALUES (?, ?, NULL, ?, 'email_ceo_digest', 'CEO & Leadership Team', ?, 'Morning digest with 8% Voltara LFP increase', 'approved_simulated_send', ?, ?, ?)`,
    ).run(
      outId,
      DEMO_ORG_ID,
      v1Brief.id,
      `SignalBrief Morning Brief v${v1Brief.version}`,
      JSON.stringify({ approvedAt: ts, briefingId: v1Brief.id }),
      ts,
      ts,
    );

    await simulateEveningVoltaraCorrection(db);

    const alerts = db
      .prepare(
        `SELECT * FROM notification_outbox WHERE organization_id = ? AND channel = 'forwarded_correction_alert'`,
      )
      .all(DEMO_ORG_ID) as Array<{
      subject: string;
      body: string;
      recipient: string;
      story_id: string;
      approval_metadata_json: string;
    }>;

    expect(alerts.length).toBeGreaterThanOrEqual(1);
    expect(alerts[0]!.body).toContain("CEO & Leadership Team");
    expect(alerts[0]!.body).toContain("Suggested follow-up note:");
    expect(alerts[0]!.subject.toLowerCase()).toContain("correction");
    const meta = JSON.parse(alerts[0]!.approval_metadata_json) as { draftFollowUpNote?: string };
    expect(meta.draftFollowUpNote).toContain("CORRECTION");
    expect(meta.draftFollowUpNote).toContain("3%");
  });

  it("handles a completely unseen Day-2 organization, Sodium-Ion 18% -> 5% correction, and dynamic Hindi transliteration", () => {
    const db = openDatabase(":memory:");
    const unseenOrgId = "org_nexgen_unseen";
    const unseenUserId = "user_nexgen_unseen";
    const ts = "2026-12-13T01:00:00.000Z";
    upsertUser(db, {
      id: unseenUserId,
      name: "Meera Nair",
      email: "meera@nexgenpack.example.com",
      timezone: "Asia/Kolkata",
      language: "en",
      created_at: ts,
      updated_at: ts,
    });
    upsertOrganization(db, {
      id: unseenOrgId,
      user_id: unseenUserId,
      name: "NexGen Pack Systems Pvt Ltd",
      industry: "EV Battery Pack Manufacturing",
      description: "Battery pack assembler for commercial EVs",
      geography: "Tamil Nadu, India",
      business_model: "B2B Pack Supply",
      procurement_profile: "Mixed bulk orders (0.5 MWh to 4 MWh per quarter)",
      customer_segments: "2W and 3W EV OEMs",
      competitors_json: JSON.stringify(["ApexDrive"]),
      suppliers_json: JSON.stringify(["Helios", "Cygni"]),
      strategic_priorities_json: JSON.stringify(["sodium-ion supply", "BIS safety"]),
      risk_tolerance: "moderate",
      relevance_weights_json: JSON.stringify({
        businessImpact: 0.3,
        financialImpact: 0.25,
        urgency: 0.18,
        strategicImpact: 0.15,
        regulatorySafetySensitivity: 0.12,
      }),
      ignored_topics_json: JSON.stringify(["cryptocurrency"]),
      preferred_briefing_length: "medium",
      is_demo_data: 0,
      created_at: ts,
      updated_at: ts,
    });
    upsertSource(db, {
      id: "src_unseen_rss",
      organization_id: unseenOrgId,
      name: "Chennai Battery Dispatch",
      source_type: "rss",
      url: "https://unseen-day2.example.com/feed",
      feed_url: "https://unseen-day2.example.com/feed.xml",
      language: "en",
      source_category: "trade_newsletter",
      authority_tier: "specialist_trade",
      enabled: 1,
      poll_interval_minutes: 30,
      etag: null,
      last_modified: null,
      last_cursor: null,
      last_attempt_at: null,
      last_success_at: null,
      last_new_item_at: null,
      last_error: null,
      consecutive_failures: 0,
      status_mode: "live_ready",
      is_demo_data: 0,
      created_at: ts,
      updated_at: ts,
    });

    const heliosMorning = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_unseen_rss",
        url: "https://unseen-day2.example.com/helios-18",
        title: "Helios confirms 18% sodium-ion cell price hike from Q2",
        bodyText:
          "Trade bulletin: Unnamed distributors claim Helios sodium-ion contract pricing is expected to jump 18%, though Helios issued no official notice.",
        publishedAt: "2026-12-13T02:10:00.000Z",
      }),
      { isDemoData: false },
    ).article;
    processArticleIntoIntelligence(db, unseenOrgId, heliosMorning);

    const heliosFix = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_unseen_rss",
        url: "https://unseen-day2.example.com/helios-5",
        title: "Correction Notice: Helios sodium-ion increase is 5% (not 18%) below 500 kWh",
        bodyText:
          "Correction Notice: Helios sodium-ion price adjustment is 5% instead of 18%, applying strictly below 500 kWh orders.",
        publishedAt: "2026-12-13T11:30:00.000Z",
      }),
      { isDemoData: false },
    ).article;
    const res = processArticleIntoIntelligence(db, unseenOrgId, heliosFix);
    expect(res.action).toBe("applied_correction");

    const hindiReport = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_unseen_rss",
        url: "https://unseen-day2.example.com/hindi-safety",
        title: "लिथियम सेल सुरक्षा पर संजय मेहता की रिपोर्ट: थर्मल जांच अनिवार्य",
        bodyText:
          "चैन्नई। भारतीय बैटरी व्यापारी संजय मेहता ने बताया कि लिथियम बैटरी पैक कीमत में 6% गिरावट आई है।",
        publishedAt: "2026-12-13T03:00:00.000Z",
      }),
      { isDemoData: false },
    ).article;
    processArticleIntoIntelligence(db, unseenOrgId, hindiReport);
    expect(hindiReport.original_language).toBe("hi");
    expect(hindiReport.translated_summary).toMatch(/Sanjay\s+Meht?a/i);
    expect(hindiReport.translated_summary?.toLowerCase()).toContain("lithium");

    const org = getOrganization(db, unseenOrgId)!;
    expect(org.name).toBe("NexGen Pack Systems Pvt Ltd");
    const stories = listStories(db, unseenOrgId);
    expect(stories).toHaveLength(2);
    const heliosStory = stories.find((s) => s.title.toLowerCase().includes("helios"))!;
    expect(heliosStory.relevance_explanation).toContain("Helios");
    expect(heliosStory.relevance_explanation).not.toContain("Voltara");
  });

  it("runs schedule handler cleanly without crashing when Telegram credentials are omitted", async () => {
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevChat = process.env.TELEGRAM_CHAT_ID;
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    process.env.DATABASE_URL = ":memory:";
    resetCachedDb();

    try {
      const db = (await import("../server/database/connection.js")).getDb();
      await loadDemoWorkspace(db, { reset: true });
      const summary = await executeScheduledCycle({
        scheduleId: "morning-briefing",
        organizationId: DEMO_ORG_ID,
      });
      expect(summary.briefingVersion).toBeGreaterThanOrEqual(2);
      expect(summary.telegramStatus).toBe("skipped_unconfigured");

      // Routine monitoring cycle with no urgent safety/<=7d-deadline/forwarded-correction triggers holds items for Morning Brief
      db.prepare("UPDATE stories SET safety_watch = 0").run();
      const in20Days = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
      db.prepare("UPDATE regulatory_items SET comment_deadline = ?").run(in20Days);
      const monRoutine = await executeScheduledCycle({
        scheduleId: "monitoring-cycle",
        organizationId: DEMO_ORG_ID,
      });
      expect(monRoutine.urgentTriggered).toBe(false);
      expect(monRoutine.telegramStatus).toBe("skipped_non_urgent");

      // Trigger urgent path via exact 3-day milestone deadline
      const in3Days = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
      db.prepare("UPDATE regulatory_items SET comment_deadline = ?").run(in3Days);
      const monUrgent = await executeScheduledCycle({
        scheduleId: "monitoring-cycle",
        organizationId: DEMO_ORG_ID,
      });
      expect(monUrgent.urgentTriggered).toBe(true);
      expect(monUrgent.urgentReasons.some((r) => r.includes("deadline"))).toBe(true);
    } finally {
      resetCachedDb();
      if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevChat !== undefined) process.env.TELEGRAM_CHAT_ID = prevChat;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });

  it("renders 'What would change this' in briefings, emits evidence transition alerts, and applies plain-language mute feedback while protecting safety/regulatory items", async () => {
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db, { reset: true });

    const v1 = listBriefings(db, DEMO_ORG_ID)[0]!;
    const v1Content = JSON.parse(v1.content_json) as BriefingContent;
    const v1Items = [
      ...v1Content.actNow,
      ...v1Content.importantDevelopments,
      ...v1Content.lowConfidenceWatchlist,
    ];
    expect(v1Items.some((item) => Boolean(item.whatWouldChangeThis))).toBe(true);
    expect(v1Items.some((item) => item.title.toLowerCase().includes("kestrel"))).toBe(true);

    // Unverified rumour receives named confirmation -> transitions to Moderate and emits alert
    const oemStory = listStories(db, DEMO_ORG_ID).find((s) => s.title.toLowerCase().includes("2w oem"))!;
    expect(oemStory.evidence_label).toBe("Unverified");

    const officialConfirm = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_gov_safety_pdf",
        url: "https://unseen.example.com/oem-official-vendor-circular",
        title: "Major 2W OEM confirms dropping current battery pack supplier over Q1 delivery slippage",
        bodyText:
          "Official Hosur filing confirms the top-3 Indian 2W EV OEM is dropping its external battery pack supplier due to Q1 delivery slippage, verifying earlier chatter.",
        publishedAt: "2026-12-13T05:00:00.000Z",
      }),
      { isDemoData: false },
    ).article;
    const transitionOutcome = processArticleIntoIntelligence(db, DEMO_ORG_ID, officialConfirm);
    expect(transitionOutcome.storyId).toBe(oemStory.id);

    const oemAfter = getStoryDetail(db, oemStory.id)!;
    expect(["Moderate", "High"]).toContain(oemAfter.story.evidence_label);
    const transitions = db
      .prepare("SELECT * FROM notification_outbox WHERE organization_id = ? AND channel = 'evidence_transition_alert'")
      .all(DEMO_ORG_ID) as Array<{ subject: string; body: string }>;
    expect(transitions.length).toBeGreaterThanOrEqual(1);
    expect(transitions[0]!.subject).toContain("Unverified ->");

    // Plain-language feedback: mute solid-state announcements, keep safety + regulation protected
    const nlRes = applyPlainLanguagePreferenceFeedback(db, {
      organizationId: DEMO_ORG_ID,
      instruction: "stop showing me solid-state announcements",
    });
    expect(nlRes.action).toBe("muted");
    expect(nlRes.ignoredTopics).toContain("solid-state");

    const v2 = generateMorningBriefing(db, DEMO_ORG_ID);
    const v2Content = JSON.parse(v2.content_json) as BriefingContent;
    const v2AllTitles = [
      ...v2Content.actNow,
      ...v2Content.importantDevelopments,
      ...v2Content.regulatoryWatch,
      ...v2Content.emergingSignals,
      ...v2Content.lowConfidenceWatchlist,
    ].map((i) => i.title.toLowerCase());

    expect(v2AllTitles.some((t) => t.includes("kestrel"))).toBe(false);
    expect(v2Content.actNow.some((i) => i.safetyWatch)).toBe(true);
    expect(v2Content.regulatoryWatch.length).toBeGreaterThanOrEqual(1);

    // Even attempting to mute 'sb-evb-204' must NOT block regulatory safety items
    applyPlainLanguagePreferenceFeedback(db, {
      organizationId: DEMO_ORG_ID,
      instruction: "stop showing me sb-evb-204",
    });
    const v3 = generateMorningBriefing(db, DEMO_ORG_ID);
    const v3Content = JSON.parse(v3.content_json) as BriefingContent;
    expect(v3Content.regulatoryWatch.some((r) => r.title.toLowerCase().includes("sb-evb-204"))).toBe(true);
  });
});

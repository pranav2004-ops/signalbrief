import { describe, expect, it } from "vitest";
import { openDatabase, resetCachedDb } from "../server/database/connection.js";
import { createId, listBriefings, nowIso } from "../server/database/repositories.js";
import { loadDemoWorkspace, processArticleIntoIntelligence, simulateEveningVoltaraCorrection } from "../server/pipeline/orchestrator.js";
import { executeScheduledCycle } from "../server/schedules/runner.js";
import { DEMO_ORG_ID } from "../server/demo/sources.js";
import { authorizeTelegramMessage } from "../agent/channels/telegram.js";
import { extractClaimsFromArticle, extractPrimaryEntity } from "../server/claims/extractor.js";
import { buildDeterministicHindiSummary } from "../server/normalization/normalize.js";
import { calculateBusinessRelevance, calculateRupeeExposure } from "../server/ranking/scorer.js";
import { getOrganization, getStoryDetail, listStories, upsertSource } from "../server/database/repositories.js";
import { BACKGROUND_NOISE_ARTICLES } from "../server/demo/fixtures.js";
import { persistRawDocument } from "../server/ingestion/service.js";
import { buildManualDocument, parseForwardedNewsletterOrSlackExport } from "../server/ingestion/adapters/manual-adapter.js";
import { unwrapFeedLinkUrl } from "../server/ingestion/adapters/rss-adapter.js";
import { parsePublicTelegramHtml } from "../server/ingestion/adapters/telegram-public-adapter.js";
import { detectReplyOverstatement } from "../agent/hooks/overstatement-guard.js";
import { investigateForwardedNews } from "../server/pipeline/missed-coverage.js";
import { applyPlainLanguagePreferenceFeedback, listOpenLoops } from "../server/corrections/engine.js";
import type { BriefingContent } from "../server/briefing/generator.js";
import morningBriefingSchedule from "../agent/schedules/morning-briefing.js";

describe("Phase 11 (Part 1 Bugs 1-6): Alert Dedupe, Forwarded Recipient Hygiene, Morning Format & Telegram Owner Guard", () => {
  it("Bug #1: deadline alerts fire ONLY on 7, 3, 1 day milestones and six runs on day 4 / day 7 never repeat", async () => {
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
      db.prepare("UPDATE stories SET safety_watch = 0").run();

      // At 4 days before deadline: 6 monitoring runs send 0 deadline alerts
      const in4Days = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
      db.prepare("UPDATE regulatory_items SET comment_deadline = ?").run(in4Days);
      let day4SentCount = 0;
      for (let i = 0; i < 6; i++) {
        const res = await executeScheduledCycle({ scheduleId: "monitoring-cycle", organizationId: DEMO_ORG_ID });
        if (res.urgentTriggered) day4SentCount++;
      }
      expect(day4SentCount).toBe(0);

      // At 7 days milestone: 6 monitoring runs send exactly 1 deadline alert
      const in7Days = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
      db.prepare("UPDATE regulatory_items SET comment_deadline = ?").run(in7Days);
      let day7SentCount = 0;
      for (let i = 0; i < 6; i++) {
        const res = await executeScheduledCycle({ scheduleId: "monitoring-cycle", organizationId: DEMO_ORG_ID });
        if (res.urgentTriggered) day7SentCount++;
      }
      expect(day7SentCount).toBe(1);
    } finally {
      resetCachedDb();
      if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevChat !== undefined) process.env.TELEGRAM_CHAT_ID = prevChat;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });

  it("Bug #2 & #3: correction alert sends ONCE across 6 runs, and own Telegram digest (chat ID '1') never triggers 'Hi 1,'", async () => {
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevChat = process.env.TELEGRAM_CHAT_ID;
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_CHAT_ID = "1";
    process.env.DATABASE_URL = ":memory:";
    resetCachedDb();

    try {
      const db = (await import("../server/database/connection.js")).getDb();
      await loadDemoWorkspace(db, { reset: true });
      db.prepare("UPDATE stories SET safety_watch = 0").run();
      db.prepare("UPDATE regulatory_items SET comment_deadline = '2027-03-01'").run();

      const v1Brief = listBriefings(db, DEMO_ORG_ID)[0]!;
      const ts = nowIso();

      // Own scheduled digest sent to chat ID "1" AND an external CEO email to "Priya Nair (CEO)"
      db.prepare(
        `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
         VALUES (?, ?, NULL, ?, 'telegram_digest', '1', 'Self digest', 'Voltara 8% morning update', 'sent', '{}', ?, ?)`,
      ).run(createId("out"), DEMO_ORG_ID, v1Brief.id, ts, ts);

      db.prepare(
        `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
         VALUES (?, ?, NULL, ?, 'email_ceo_digest', 'Priya Nair (CEO)', 'Morning Brief v1', 'Voltara 8% increase note', 'approved_local_simulated', '{}', ?, ?)`,
      ).run(createId("out"), DEMO_ORG_ID, v1Brief.id, ts, ts);

      await simulateEveningVoltaraCorrection(db);

      const alerts = db
        .prepare("SELECT * FROM notification_outbox WHERE organization_id = ? AND channel = 'forwarded_correction_alert'")
        .all(DEMO_ORG_ID) as Array<{ recipient: string; body: string }>;
      expect(alerts).toHaveLength(1);
      expect(alerts[0]!.recipient).toBe("Priya Nair (CEO)");
      expect(alerts[0]!.body).not.toContain("Hi 1,");
      expect(alerts[0]!.body).toContain("Hi Priya Nair (CEO),");

      // Six monitoring checks emit the forwarded correction alert ONCE
      let sentCount = 0;
      for (let i = 0; i < 6; i++) {
        const res = await executeScheduledCycle({ scheduleId: "monitoring-cycle", organizationId: DEMO_ORG_ID });
        if (res.urgentTriggered) sentCount++;
      }
      expect(sentCount).toBe(1);
    } finally {
      resetCachedDb();
      if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevChat !== undefined) process.env.TELEGRAM_CHAT_ID = prevChat;
      else delete process.env.TELEGRAM_CHAT_ID;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });

  it("Bug #4: Morning Telegram digest lists <=3 concrete items including Voltara price news, deadline date, and p.22", async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;
    process.env.DATABASE_URL = ":memory:";
    resetCachedDb();

    try {
      const db = (await import("../server/database/connection.js")).getDb();
      await loadDemoWorkspace(db, { reset: true });
      const summary = await executeScheduledCycle({
        scheduleId: "morning-briefing",
        organizationId: DEMO_ORG_ID,
      });
      expect(summary.digestText).toContain("TOP 3 ITEMS:");
      expect(summary.digestText).toContain("VP-2611-C");
      expect(summary.digestText).toContain("31 Dec");
      expect(summary.digestText).toContain("p.22");
      expect(summary.digestText.toLowerCase()).toContain("voltara");
      expect(summary.digestText).not.toContain("4 important developments");
    } finally {
      resetCachedDb();
      if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });

  it("Bug #5: Telegram bot enforces private owner filter and rejects second accounts or group chats", () => {
    const prevChat = process.env.TELEGRAM_CHAT_ID;
    process.env.TELEGRAM_CHAT_ID = "123456789";
    try {
      const unauthorizedPrivate = authorizeTelegramMessage({
        chat: { type: "private" },
        from: { id: 987654321 },
      });
      expect(unauthorizedPrivate).toBeNull();

      const groupChat = authorizeTelegramMessage({
        chat: { type: "group" },
        from: { id: 123456789 },
      });
      expect(groupChat).toBeNull();

      const ownerPrivate = authorizeTelegramMessage({
        chat: { type: "private" },
        from: { id: 123456789 },
      });
      expect(ownerPrivate).not.toBeNull();
    } finally {
      if (prevChat !== undefined) process.env.TELEGRAM_CHAT_ID = prevChat;
      else delete process.env.TELEGRAM_CHAT_ID;
    }
  });

  it("Bug #6 & Part 2 #11: morning schedule invokes eve to(telegram).send(...) and unrelated ingests never re-send safety alerts", async () => {
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevChat = process.env.TELEGRAM_CHAT_ID;
    const prevDbUrl = process.env.DATABASE_URL;
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    process.env.TELEGRAM_CHAT_ID = "424242";
    process.env.DATABASE_URL = ":memory:";
    resetCachedDb();

    try {
      const db = (await import("../server/database/connection.js")).getDb();
      await loadDemoWorkspace(db, { reset: true });

      const sentPayloads: Array<{ chatId: string; message: string }> = [];
      let pendingPromise: Promise<unknown> = Promise.resolve();
      await morningBriefingSchedule.run({
        appAuth: { authenticator: "app", principalId: "eve:app", principalType: "runtime" } as any,
        waitUntil(p) {
          pendingPromise = p;
        },
        to(_channel: unknown, target: unknown) {
          return {
            async send(msg: string) {
              sentPayloads.push({ chatId: (target as { chatId: string }).chatId, message: msg });
              return { id: "sess_test" } as any;
            },
          } as any;
        },
      });
      await pendingPromise;

      expect(sentPayloads).toHaveLength(1);
      expect(sentPayloads[0]!.chatId).toBe("424242");
      expect(sentPayloads[0]!.message).toContain("VP-2611-C");
      expect(sentPayloads[0]!.message).toContain("p.22");

      // #11: Unrelated non-safety article arriving during monitoring cycle does NOT trigger safety alert
      db.prepare("UPDATE regulatory_items SET comment_deadline = '2027-03-01'").run();
      const nonSafety = persistRawDocument(
        db,
        buildManualDocument({
          sourceId: "src_trade_newsletter",
          url: "https://unseen.example.com/unrelated-port-update",
          title: "Routine port customs transit times steady across Chennai terminal",
          bodyText: "Container dwell times remained normal at Chennai port this week.",
          publishedAt: "2026-12-13T06:00:00.000Z",
        }),
        { isDemoData: false },
      ).article;
      processArticleIntoIntelligence(db, DEMO_ORG_ID, nonSafety);
      const mon = await executeScheduledCycle({ scheduleId: "monitoring-cycle", organizationId: DEMO_ORG_ID });
      expect(mon.urgentTriggered).toBe(false);
    } finally {
      resetCachedDb();
      if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
      else delete process.env.TELEGRAM_BOT_TOKEN;
      if (prevChat !== undefined) process.env.TELEGRAM_CHAT_ID = prevChat;
      else delete process.env.TELEGRAM_CHAT_ID;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });

  it("Part 2 #9, #10, #13 & #17: fixes entity/Hinglish text, 2W registrations get 'no action now', parses Google Alerts / t.me / Slack / .eml, and hook blocks overstatement", async () => {
    // #9: Never extract "Hearing" as a company name
    expect(
      extractPrimaryEntity(
        "Analyst post hints vendor change",
        "Hearing chatter from Hosur supply chain circles that a 2W OEM may drop a supplier.",
      ),
    ).not.toBe("Hearing");

    // #9: Never emit "makers Ko cost relief"
    const hindiOut = buildDeterministicHindiSummary(
      "लिथियम कीमतें तीन महीने के निचले स्तर पर, बैटरी पैक निर्माताओं को राहत की उम्मीद",
      "बैटरी पैक निर्माताओं को राहत की उम्मीद है।",
    );
    expect(hindiOut.translatedTitle).not.toMatch(/\bKo\b/);
    expect(hindiOut.translatedTitle.toLowerCase()).toContain("cost relief expected");

    // #10: Rising 2W registrations -> market stat, "no action now"
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db, { reset: true });
    const regGrowth = BACKGROUND_NOISE_ARTICLES.find((a) => a.id === "demo-bg-2")!;
    const regArt = persistRawDocument(
      db,
      buildManualDocument({ sourceId: regGrowth.sourceId, title: regGrowth.title, bodyText: regGrowth.body, url: regGrowth.url }),
      { isDemoData: true },
    ).article;
    const regClaims = extractClaimsFromArticle(regArt);
    expect(regClaims[0]!.claimType).not.toBe("price_change");
    const org = getOrganization(db, DEMO_ORG_ID)!;
    const regRel = calculateBusinessRelevance({
      org,
      storyText: `${regArt.title}\n${regArt.body_text}`,
      category: "market",
      claims: regClaims.map((c, idx) => ({
        id: `c_${idx}`,
        story_id: "s",
        claim_text: c.claimText,
        subject: c.subject,
        predicate: c.predicate,
        claim_type: c.claimType,
        claim_status: c.claimStatus,
        value_json: JSON.stringify(c.value),
        applicability_text: c.applicabilityText,
        valid_from: null,
        valid_to: null,
        created_at: nowIso(),
        supersedes_claim_id: null,
      })),
      evidenceLabel: "Moderate",
    });
    expect(regRel.recommendedAction).toBe("no action now");

    // #13: Google Alerts redirect unwrap, t.me/s/ parser, forwarded newsletter & Slack JSON export
    expect(unwrapFeedLinkUrl("https://www.google.com/url?rct=j&sa=t&url=https://evwire.example.com/story&ct=ga")).toBe(
      "https://evwire.example.com/story",
    );
    const tgDocs = parsePublicTelegramHtml(
      `<html><body><div class="tgme_channel_info_header_title">BatteryWire</div>
       <div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="BatteryWire/42">
       <div class="tgme_widget_message_text">Cathode precursor output rose across Tamil Nadu cell plants this week.</div>
       <a class="tgme_widget_message_date" href="https://t.me/BatteryWire/42"><time datetime="2026-12-13T06:00:00Z"></time></a>
       </div></div></body></html>`,
      { id: "src_tg_pub", organizationId: DEMO_ORG_ID, name: "BatteryWire", sourceType: "telegram_public", url: "https://t.me/s/BatteryWire" },
      nowIso(),
    );
    expect(tgDocs).toHaveLength(1);
    expect(tgDocs[0]!.canonicalUrl).toContain("t.me/BatteryWire/42");

    const slackDocs = parseForwardedNewsletterOrSlackExport({
      rawPayload: JSON.stringify([{ type: "message", text: "Supplier ZincCell raised separator prices 7% in Q1.", ts: "1797120000", user: "ops_lead" }]),
    });
    expect(slackDocs).toHaveLength(1);
    expect(slackDocs[0]!.bodyText).toContain("ZincCell");

    const emlDocs = parseForwardedNewsletterOrSlackExport({
      rawPayload: "From: alerts@batterywire.example\nSubject: Fwd: Precursor Tariff Circular\nDate: 2026-12-12\n\nOfficial tariff notice drops duty by 2.5%.",
    });
    expect(emlDocs).toHaveLength(1);
    expect(emlDocs[0]!.title).toBe("Precursor Tariff Circular");

    // #17: Overstatement guard hook catches "High evidence" / "confirmed" on a Low story
    const violation = detectReplyOverstatement({
      replyText: "The Kestrel Energy solid-state prototype has High evidence and is officially confirmed.",
      lowOrUnverifiedTitles: [{ title: "Kestrel Energy claims solid-state breakthrough delivering 2x EV range", label: "Low" }],
      draftTitles: [],
    });
    expect(violation).not.toBeNull();
    expect(violation).toContain("Overstatement blocked");
  });

  it("Part 3 Features A-E: 'You missed this', 'What I dropped', rupee exposure (₹), open loops, and Hindi brief", async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;
    process.env.DATABASE_URL = ":memory:";
    resetCachedDb();

    try {
      const db = (await import("../server/database/connection.js")).getDb();
      await loadDemoWorkspace(db, { reset: true });
      const org = getOrganization(db, DEMO_ORG_ID)!;

      // Feature C (Morning 8% vs Evening 3% below 1 MWh Rupee Exposure)
      const voltaraMorning = listStories(db, DEMO_ORG_ID).find((s) => s.title.toLowerCase().includes("voltara"))!;
      const morningExp = calculateRupeeExposure({ org, claims: getStoryDetail(db, voltaraMorning.id)!.claims });
      expect(morningExp?.extraCostLakhs).toBeCloseTo(32.26, 1);

      await simulateEveningVoltaraCorrection(db);
      const eveningExp = calculateRupeeExposure({ org, claims: getStoryDetail(db, voltaraMorning.id)!.claims });
      expect(eveningExp?.extraCostLakhs).toBeCloseTo(2.59, 1);
      expect(eveningExp?.summary).toContain("₹2.59 lakh/qtr");
      expect(eveningExp?.summary).toContain("0.6/2.8 MWh");

      // Feature D (Open loops tracked with supplier question)
      const loops = listOpenLoops(db, DEMO_ORG_ID, "open");
      expect(loops.length).toBeGreaterThanOrEqual(2);
      expect(loops.some((l) => Boolean(l.draft_question?.includes("confirm in writing")))).toBe(true);

      // Feature B (What I dropped populated cleanly)
      const briefRow = listBriefings(db, DEMO_ORG_ID)[0]!;
      const briefContent = JSON.parse(briefRow.content_json) as BriefingContent;
      expect(briefContent.droppedCounts?.totalDropped).toBeGreaterThanOrEqual(2);
      expect((briefContent.droppedItems ?? []).length).toBeGreaterThanOrEqual(2);

      // Feature A ("You missed this": 1. already_seen, 2. filtered_out -> unmutes, 3. never_covered_source -> adds source)
      const seenDiag = await investigateForwardedNews(db, {
        organizationId: DEMO_ORG_ID,
        forwardedTextOrUrl: "Voltara LFP price adjustment 3% applies below 1 MWh",
      });
      expect(seenDiag.verdict).toBe("already_seen");

      applyPlainLanguagePreferenceFeedback(db, {
        organizationId: DEMO_ORG_ID,
        instruction: "stop showing me solid-state announcements",
      });
      const filteredDiag = await investigateForwardedNews(db, {
        organizationId: DEMO_ORG_ID,
        forwardedTextOrUrl: "Kestrel Energy claims solid-state breakthrough delivering 2x EV range",
      });
      expect(filteredDiag.verdict).toBe("filtered_out");
      expect(filteredDiag.fixApplied.toLowerCase()).toContain("unmuted");

      const missedDiag = await investigateForwardedNews(db, {
        organizationId: DEMO_ORG_ID,
        forwardedTextOrUrl: "Meridian Cells raises 21700 NMC pack prices by 9% in Pune",
      });
      expect(missedDiag.verdict).toBe("never_covered_source");
      expect(missedDiag.storyId).toBeTruthy();

      // Feature E (Hindi Morning Brief output)
      const hiSummary = await executeScheduledCycle({
        scheduleId: "morning-briefing",
        organizationId: DEMO_ORG_ID,
        language: "hi",
      });
      expect(hiSummary.digestText).toContain("हिन्दी सारांश");
      expect(hiSummary.digestText).toContain("छोड़े गए आइटम");
    } finally {
      resetCachedDb();
      if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });
});

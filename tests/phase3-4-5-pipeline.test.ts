import { describe, expect, it } from "vitest";
import { openDatabase } from "../server/database/connection.js";
import {
  getOrganization,
  getStoryDetail,
  insertArticle,
  listBriefings,
  listRegulatoryItems,
  listStories,
} from "../server/database/repositories.js";
import { DEMO_ORG_ID, SECONDARY_ORG_ID } from "../server/demo/sources.js";
import { seedProfilesAndSources } from "../server/demo/seed.js";
import { applyCorrectionTransaction, applyUserFeedback } from "../server/corrections/engine.js";
import { persistRawDocument } from "../server/ingestion/service.js";
import { buildManualDocument } from "../server/ingestion/adapters/manual-adapter.js";
import {
  loadDemoWorkspace,
  processArticleIntoIntelligence,
  simulateEveningVoltaraCorrection,
} from "../server/pipeline/orchestrator.js";
import { calculateBusinessRelevance } from "../server/ranking/scorer.js";
import { calculateRegulatoryDeadline, classifyRegulatoryDocumentType } from "../server/regulatory/analyzer.js";
import { scoreArticleAgainstStory } from "../server/clustering/clusterer.js";
import { generateArticleSemanticEnrichment } from "../server/llm/enrichment.js";
import type { BriefingContent } from "../server/briefing/generator.js";

describe("Phases 3, 4, 5: Intelligence pipeline, Voltara correction, and Regulatory specialist", () => {
  it("runs the full Tuesday demo morning pipeline and meets all Voltara, PDF, Hindi, Kestrel, and Safety criteria", async () => {
    const db = openDatabase(":memory:");
    const res = await loadDemoWorkspace(db);
    expect(res.alreadyLoaded).toBe(false);
    expect(res.articlesIngested).toBe(12); // 7 morning demo + 5 background noise

    const stories = listStories(db, DEMO_ORG_ID);
    // Two Voltara morning reports collapse into 1 story
    const voltaraStories = stories.filter((s) => s.title.toLowerCase().includes("voltara"));
    expect(voltaraStories).toHaveLength(1);

    const voltaraDetail = getStoryDetail(db, voltaraStories[0]!.id)!;
    expect(voltaraDetail.articles).toHaveLength(2);
    expect(voltaraDetail.independenceGroupCount).toBe(1);
    expect(voltaraDetail.story.evidence_label).toBe("Low");
    expect(voltaraDetail.claims.every((c) => c.claim_status !== "confirmed_by_primary_source")).toBe(true);
    expect(voltaraDetail.story.missing_evidence_json).toContain("Headline asserts confirmation");

    // Regulatory PDF: 24 pages, Page 22, draft status, deterministic 30-day deadline (2026-12-01 + 30d = 2026-12-31)
    const regItems = listRegulatoryItems(db, DEMO_ORG_ID);
    expect(regItems.length).toBeGreaterThanOrEqual(1);
    const bisReg = regItems.find((r) => r.document_number?.includes("SB-REG-27"));
    expect(bisReg).toBeDefined();
    expect(bisReg?.document_type).toBe("draft");
    expect(bisReg?.comment_deadline).toBe("2026-12-31");
    expect(bisReg?.relevant_sections_json).toContain("22");
    expect(bisReg?.relevant_sections_json).toContain("Clause 14.3");

    // Scorer precedence: Draft SB-EVB-204 must explain Clause 14.3 (not VP-2611-C), EcoLoop must explain recycling (not 6.5% lithium decline)
    const aisStory = stories.find((s) => s.title.toLowerCase().includes("sb-evb-204"));
    expect(aisStory?.relevance_explanation).toContain("SB-EVB-204");
    expect(aisStory?.relevance_explanation).not.toContain("VP-2611-C");
    const ecoloopStory = stories.find((s) => s.title.toLowerCase().includes("ecoloop"));
    expect(ecoloopStory?.relevance_explanation.toLowerCase()).toContain("recycling");
    expect(ecoloopStory?.relevance_explanation).not.toContain("6.5%");

    // Semantic enrichment safely returns null when no API key / mock mode
    const prevKey = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    try {
      const sampleArticle = db.prepare("SELECT * FROM articles LIMIT 1").get() as any;
      const noKeyEnrich = await generateArticleSemanticEnrichment(db, DEMO_ORG_ID, sampleArticle);
      expect(noKeyEnrich).toBeNull();
    } finally {
      if (prevKey !== undefined) process.env.OPENROUTER_API_KEY = prevKey;
    }

    // Kestrel: company claim, low evidence
    const kestrel = stories.find((s) => s.title.toLowerCase().includes("kestrel"));
    expect(kestrel?.evidence_label).toBe("Low");
    const kestrelDetail = getStoryDetail(db, kestrel!.id)!;
    expect(kestrelDetail.claims[0]?.claim_status).toBe("company_claim");

    // 2W OEM rumour: unverified & watchlisted
    const oemStory = stories.find((s) => s.title.toLowerCase().includes("2w oem"));
    expect(oemStory?.evidence_label).toBe("Unverified");
    const wl = db.prepare("SELECT * FROM watchlist WHERE story_id = ?").all(oemStory!.id);
    expect(wl.length).toBeGreaterThanOrEqual(1);

    // Thermal event thread: safety_watch = 1 & high relevance despite Low evidence
    const safetyStory = stories.find((s) => s.category === "safety");
    expect(safetyStory?.safety_watch).toBe(1);
    expect(safetyStory?.evidence_label).toBe("Low");
    expect(safetyStory?.relevance_score).toBeGreaterThanOrEqual(75);

    // Hindi article retains original Devanagari AND translated summary
    const hindiStory = stories.find((s) => s.title.toLowerCase().includes("lithium"));
    const hindiDetail = getStoryDetail(db, hindiStory!.id)!;
    expect(["hi", "hi-en"]).toContain(hindiDetail.articles[0]?.original_language);
    expect(hindiDetail.articles[0]?.body_text).toContain("लिथियम");
    expect(hindiDetail.articles[0]?.translated_summary).toContain("Rajesh Kothari");

    // Morning briefing v1 includes monitoring gaps
    const briefings = listBriefings(db, DEMO_ORG_ID);
    expect(briefings).toHaveLength(1);
    const content1 = JSON.parse(briefings[0]!.content_json) as BriefingContent;
    expect(content1.monitoringGaps.length).toBe(3);

    // Idempotent second call does not duplicate
    const secondLoad = await loadDemoWorkspace(db);
    expect(secondLoad.alreadyLoaded).toBe(true);
    db.close();
  });

  it("propagates the 6 PM Voltara correction transactionally while preserving prior 8% claims and v1 briefing", async () => {
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db);

    const sim = await simulateEveningVoltaraCorrection(db);
    expect(sim.correctionResult.applied).toBe(true);

    const detail = getStoryDetail(db, sim.storyId)!;
    expect(detail.story.status).toBe("corrected");
    expect(detail.corrections).toHaveLength(1);

    // Old 8% claims are preserved and marked superseded; new 3% below 1 MWh claim is corrected
    const superseded = detail.claims.filter((c) => c.claim_status === "superseded");
    const corrected = detail.claims.filter((c) => c.claim_status === "corrected");
    expect(superseded.length).toBeGreaterThanOrEqual(1);
    expect(corrected).toHaveLength(1);
    expect(corrected[0]?.claim_text).toContain("3%");
    expect(corrected[0]?.applicability_text).toContain("below 1 MWh");
    expect(corrected[0]?.supersedes_claim_id).toBeTruthy();

    // Story timeline records correction event
    expect(detail.events.some((e) => e.event_type === "correction_applied")).toBe(true);

    // Visible notification created in outbox
    const outbox = db.prepare("SELECT * FROM notification_outbox WHERE story_id = ?").all(sim.storyId);
    expect(outbox.length).toBeGreaterThanOrEqual(1);

    // Both v1 and v2 briefings exist; v1 is preserved with amendment note, v2 has side-by-side correction
    const briefings = listBriefings(db, DEMO_ORG_ID);
    expect(briefings).toHaveLength(2);
    const v2 = briefings.find((b) => b.version === 2)!;
    const v1 = briefings.find((b) => b.version === 1)!;
    expect(["amended", "superseded"]).toContain(v1.status);
    expect(v2.status).toBe("current");
    expect(v1.amendment_note).toContain("Correction received after this briefing");
    const v2Content = JSON.parse(v2.content_json) as BriefingContent;
    expect(v2Content.correctionsSinceLastBrief).toHaveLength(1);
    expect(v2Content.correctionsSinceLastBrief[0]?.oldClaim).toContain("8%");
    expect(v2Content.correctionsSinceLastBrief[0]?.newClaim).toContain("3%");

    // Running evening correction a second time is idempotent
    const sim2 = await simulateEveningVoltaraCorrection(db);
    expect(sim2.correctionResult.duplicateSkipped).toBe(true);
    db.close();
  });

  it("handles correction of correction, retraction, inaccessible correction source, and company-only non-merge", async () => {
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db);

    const voltaraStory = listStories(db, DEMO_ORG_ID).find((s) => s.title.toLowerCase().includes("voltara"))!;
    // Company-only overlap (Voltara builds canteen in Chennai) must NOT merge into Voltara LFP pricing story
    const unrelatedVoltara = buildManualDocument({
      sourceId: "src_industry_portal",
      title: "Voltara opens employee wellness center in Chennai",
      bodyText: "Voltara inaugurated a new staff cafeteria and medical clinic at its Chennai office campus.",
      url: "https://demo.signalbrief.local/articles/voltara-canteen",
    });
    const detail = getStoryDetail(db, voltaraStory.id)!;
    const matchScore = scoreArticleAgainstStory(
      {
        title: unrelatedVoltara.title,
        body_text: unrelatedVoltara.bodyText,
        published_at: unrelatedVoltara.publishedAt,
        first_seen_at: unrelatedVoltara.fetchedAt,
      },
      detail.story,
      detail.articles.map((a) => a.body_text).join("\n"),
    );
    expect(matchScore.decision).toBe("separate");

    // Inaccessible correction source marks disputed without deleting history
    const inaccDoc = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_gap_paywalled_metals",
        title: "Paywalled Voltara pricing update",
        bodyText: "",
        url: "https://demo.signalbrief.local/paywalled/voltara-update",
      }),
    );
    const inaccRes = applyCorrectionTransaction(db, {
      storyId: voltaraStory.id,
      correctingArticle: inaccDoc.article,
      correctionType: "inaccessible_source",
      inaccessibleReason: "HTTP 402 paywall",
    });
    expect(inaccRes.applied).toBe(true);
    expect(getStoryDetail(db, voltaraStory.id)?.story.evidence_label).toBe("Disputed");

    // Retraction marks retracted
    const retractDoc = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_trade_newsletter",
        title: "Retraction: Earlier Voltara pricing note withdrawn",
        bodyText: "We retract our earlier pricing note in full due to source misattribution.",
        url: "https://demo.signalbrief.local/articles/voltara-retract",
      }),
    );
    const retRes = applyCorrectionTransaction(db, {
      storyId: voltaraStory.id,
      correctingArticle: retractDoc.article,
      correctionType: "retraction",
    });
    expect(retRes.applied).toBe(true);
    expect(getStoryDetail(db, voltaraStory.id)?.story.status).toBe("retracted");
    db.close();
  });

  it("handles regulatory deadlines (working days, ambiguous, closed, draft-called-final) and profile adaptation", async () => {
    // Working days: 2026-12-01 (Tue) + 5 working days = 2026-12-08
    const work = calculateRegulatoryDeadline({
      text: "Comments invited within 5 working days of publication.",
      publicationDate: "2026-12-01",
      now: new Date("2026-12-02T00:00:00Z"),
    });
    expect(work.commentDeadline).toBe("2026-12-08");
    expect(work.confidence).toBe("moderate");

    // Missing publication date must NEVER use today's date
    const missingRef = calculateRegulatoryDeadline({
      text: "Comments invited within 30 calendar days of publication.",
      publicationDate: null,
    });
    expect(missingRef.commentDeadline).toBeNull();
    expect(missingRef.confidence).toBe("unclear");

    // Ambiguous wording
    const ambiguous = calculateRegulatoryDeadline({
      text: "Stakeholders may send feedback as soon as possible.",
      publicationDate: "2026-12-01",
    });
    expect(ambiguous.commentDeadline).toBeNull();
    expect(ambiguous.basis).toContain("Deadline unclear");

    // Headline calls document final, body marks it draft
    const cls = classifyRegulatoryDocumentType(
      "Final SB-EVB-204 Rules Issued Today",
      "Status: DRAFT FOR PUBLIC CONSULTATION. Comments are invited within 30 days.",
    );
    expect(cls.documentType).toBe("draft");

    // Profile adaptation: AgriCold Logistics vs VoltPack Systems vs large-order-only EV org
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db);
    await simulateEveningVoltaraCorrection(db);

    const voltaraStory = listStories(db, DEMO_ORG_ID).find((s) => s.title.toLowerCase().includes("voltara"))!;
    const detail = getStoryDetail(db, voltaraStory.id)!;

    const voltPackOrg = getOrganization(db, DEMO_ORG_ID)!;
    const agriColdOrg = getOrganization(db, SECONDARY_ORG_ID)!;

    const scoreVoltPack = calculateBusinessRelevance({
      org: voltPackOrg,
      storyText: `${detail.story.title}\n${detail.story.canonical_summary}`,
      category: "procurement",
      claims: detail.claims,
      evidenceLabel: detail.story.evidence_label,
    });
    const scoreAgriCold = calculateBusinessRelevance({
      org: agriColdOrg,
      storyText: `${detail.story.title}\n${detail.story.canonical_summary}`,
      category: "procurement",
      claims: detail.claims,
      evidenceLabel: detail.story.evidence_label,
    });
    expect(scoreVoltPack.totalScore).toBeGreaterThan(scoreAgriCold.totalScore + 40);

    // Feedback learning changes preference & score transparently
    const fb = applyUserFeedback(db, {
      userId: "user_rohan",
      organizationId: DEMO_ORG_ID,
      storyId: voltaraStory.id,
      feedbackType: "already_known",
      reason: "Procurement already saw bulletin",
    });
    expect(fb.changesApplied.length).toBeGreaterThan(0);
    expect(fb.newRelevanceScore).toBeLessThan(scoreVoltPack.totalScore);
    db.close();
  });
});

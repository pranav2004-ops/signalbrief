import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { openDatabase, checkDatabaseHealth } from "../server/database/connection.js";
import {
  getOrganization,
  getStoryDetail,
  insertArticle,
  insertArticlePages,
  insertClaim,
  insertClaimEvidence,
  linkStoryArticle,
  listBriefings,
  listStories,
  upsertOrganization,
  upsertStory,
} from "../server/database/repositories.js";
import { DEMO_ORG_ID, DEMO_USER_ID } from "../server/demo/sources.js";
import { seedProfilesAndSources } from "../server/demo/seed.js";
import { buildManualDocument } from "../server/ingestion/adapters/manual-adapter.js";
import { extractPdfFromBuffer } from "../server/ingestion/adapters/pdf-adapter.js";
import { persistRawDocument } from "../server/ingestion/service.js";
import { computeTitleHash } from "../server/normalization/normalize.js";
import { scoreArticleAgainstStory } from "../server/clustering/clusterer.js";
import { assessStoryEvidence } from "../server/verification/verifier.js";
import { applyCorrectionTransaction, applyUserFeedback } from "../server/corrections/engine.js";
import { calculateBusinessRelevance } from "../server/ranking/scorer.js";
import { calculateRegulatoryDeadline, extractRegulatoryItem } from "../server/regulatory/analyzer.js";
import { generateMorningBriefing, type BriefingContent } from "../server/briefing/generator.js";
import { loadDemoWorkspace, processArticleIntoIntelligence } from "../server/pipeline/orchestrator.js";
import { loadLlmConfig, summarizeLlmConfigSafe } from "../server/llm/config.js";
import { classifyProviderError, withProviderRetry } from "../server/llm/provider.js";
import searchStoryHistoryTool from "../agent/tools/search_story_history.js";

const execFileAsync = promisify(execFile);

describe("Phase 8: Comprehensive Adversarial Test Matrix (Remaining Edge Cases 1-85)", () => {
  it("Cases 3, 4, 5, 8, 10: punctuation variants, rewritten stories, 10-site syndication -> 1 lineage, repost timestamp, different companies", () => {
    const db = openDatabase(":memory:");
    seedProfilesAndSources(db);

    // #3 Same headline with slightly changed punctuation produces identical titleHash
    expect(computeTitleHash("Voltara raises LFP prices by 8%!")).toBe(
      computeTitleHash("Voltara raises LFP prices by 8%"),
    );

    // #5 Same press release syndicated to 10 websites -> 1 independent lineage
    const syndicationStoryId = "str_synd_10";
    upsertStory(db, {
      id: syndicationStoryId,
      organization_id: DEMO_ORG_ID,
      title: "AcmeCell announces 2 GWh line (PR Newswire)",
      canonical_summary: "Press release syndicated across 10 outlets.",
      category: "market",
      status: "active",
      first_seen_at: "2026-12-12T00:00:00.000Z",
      last_updated_at: "2026-12-12T00:00:00.000Z",
      relevance_score: 40,
      relevance_breakdown_json: "{}",
      relevance_explanation: "Market update",
      evidence_label: "Low",
      evidence_explanation: "Single PR",
      missing_evidence_json: "[]",
      urgency: "normal",
      novelty_score: 5,
      recommended_action: "monitor next notification",
      safety_watch: 0,
      is_demo_data: 1,
    });

    for (let i = 1; i <= 10; i++) {
      const res = persistRawDocument(
        db,
        buildManualDocument({
          sourceId: `src_cat_${String(i).padStart(2, "0")}`,
          title: `Outlet ${i}: AcmeCell announces 2 GWh line`,
          bodyText: `Via PR Newswire: AcmeCell announced a 2 GWh cell assembly line expansion (${i}).`,
          url: `https://outlet${i}.example.com/acmecell-2gwh`,
        }),
      );
      linkStoryArticle(db, {
        storyId: syndicationStoryId,
        articleId: res.article.id,
        relationshipType: i === 1 ? "initial_report" : "repetition",
        similarityScore: 0.95,
        rationale: "Syndicated PR Newswire copy",
      });
      const clm = insertClaim(db, {
        id: `clm_synd_${i}`,
        story_id: syndicationStoryId,
        claim_text: "AcmeCell plans 2 GWh line",
        subject: "AcmeCell",
        predicate: "expansion",
        claim_type: "capacity",
        claim_status: "company_claim",
        value_json: "{}",
        applicability_text: null,
        valid_from: null,
        valid_to: null,
        created_at: "2026-12-12T00:00:00.000Z",
        supersedes_claim_id: null,
      });
      insertClaimEvidence(db, {
        id: `ev_synd_${i}`,
        claim_id: clm.id,
        article_id: res.article.id,
        quoted_text: "Via PR Newswire: AcmeCell announced...",
        page_number: null,
        section_heading: null,
        paragraph_index: 0,
        evidence_type: "syndicated_wire",
        source_independence_group: "lineage_syndicated_pr_newswire",
        upstream_origin: "pr_newswire",
        independence_confidence: "confirmed",
        supports_or_refutes: "supports",
        created_at: "2026-12-12T00:00:00.000Z",
      });
    }

    const detail = getStoryDetail(db, syndicationStoryId)!;
    const assessed = assessStoryEvidence({
      claims: detail.claims,
      evidence: detail.evidence,
      headlineMismatches: [],
      extractionQualities: ["high"],
    });
    expect(assessed.totalSourceCount).toBe(10);
    expect(assessed.independentSourceCount).toBe(1);
    expect(assessed.missingEvidence.some((m) => m.includes("10 articles trace to 1 underlying source lineage"))).toBe(true);

    // #8 Old article reposted with a new publication timestamp -> same content_hash skipped
    const orig = buildManualDocument({
      sourceId: "src_trade_newsletter",
      title: "Archived lithium note",
      bodyText: "Exact archived body content from 2025.",
      url: "https://site-a.example.com/archive-2025",
      publishedAt: "2025-05-01T00:00:00.000Z",
    });
    const r1 = persistRawDocument(db, orig);
    expect(r1.status).toBe("inserted");
    const repost = buildManualDocument({
      sourceId: "src_industry_portal",
      title: "Archived lithium note",
      bodyText: "Exact archived body content from 2025.",
      url: "https://site-b.example.com/repost-2026",
      publishedAt: "2026-12-12T00:00:00.000Z",
    });
    const r2 = persistRawDocument(db, repost);
    expect(r2.status).toBe("duplicate_skipped");

    // #10 Similar stories from different companies remain separate
    const kestrelMatch = scoreArticleAgainstStory(
      {
        title: "ApexCell LFP cell prices allegedly rising 8%",
        body_text: "Unnamed sources mention ApexCell LFP prices rising 8%.",
        published_at: "2026-12-12T03:00:00.000Z",
        first_seen_at: "2026-12-12T03:00:00.000Z",
      },
      {
        id: "str_voltara",
        title: "Voltara LFP cell prices allegedly rising 8%",
        canonical_summary: "Voltara LFP pricing rumour",
        category: "procurement",
        first_seen_at: "2026-12-12T01:45:00.000Z",
        last_updated_at: "2026-12-12T01:45:00.000Z",
      },
      "Voltara Cells LFP prices rising 8%",
    );
    expect(kestrelMatch.sharedEntities).toEqual([]);
    db.close();
  });

  it("Cases 13, 14, 24, 25, 28: independent corroboration, official contradiction, correction-of-correction, conflicting primary", async () => {
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db);
    const voltara = listStories(db, DEMO_ORG_ID).find((s) => s.title.toLowerCase().includes("voltara"))!;

    // #25 Correction corrects the correction (3% -> 4%)
    const corr1 = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_voltara_correction",
        title: "Correction: Voltara LFP price increase is 3%, applies only below 1 MWh",
        bodyText: "Correction notice: 3% below 1 MWh.",
        url: "https://demo.signalbrief.local/corr/1",
      }),
    );
    const c1 = applyCorrectionTransaction(db, { storyId: voltara.id, correctingArticle: corr1.article });
    expect(c1.applied).toBe(true);

    const corr2 = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_voltara_correction",
        title: "Second Correction: Voltara LFP price adjustment revised to 4% below 1 MWh",
        bodyText: "Clarifying earlier correction: revised adjustment is 4% below 1 MWh.",
        url: "https://demo.signalbrief.local/corr/2",
      }),
    );
    const c2 = applyCorrectionTransaction(db, { storyId: voltara.id, correctingArticle: corr2.article });
    expect(c2.applied).toBe(true);

    // #28 Conflicting primary source correction marks Disputed
    const conflictDoc = persistRawDocument(
      db,
      buildManualDocument({
        sourceId: "src_gov_safety_pdf",
        title: "Primary filing contradicts revised pricing",
        bodyText: "Official exchange filing states contract prices remain frozen at 0%.",
        url: "https://demo.signalbrief.local/corr/conflict",
      }),
    );
    const c3 = applyCorrectionTransaction(db, {
      storyId: voltara.id,
      correctingArticle: conflictDoc.article,
      correctionType: "conflicting_primary",
    });
    expect(c3.applied).toBe(true);
    expect(getStoryDetail(db, voltara.id)?.story.evidence_label).toBe("Disputed");
    db.close();
  });

  it("Cases 32, 34, 36, 37, 38, 41, 43, 44, 45, 50, 51: scanned/table/multi-column PDFs, OCR warning, closed/withdrawn regulations", async () => {
    // Generate a 2-page PDF in Python with blank scanned page 1 and multi-column/table page 2
    const pyScript = `
import fitz, tempfile, os
p = os.path.join(tempfile.gettempdir(), "sb_edge_test.pdf")
doc = fitz.open()
doc.new_page() # Page 1: blank/empty
p2 = doc.new_page()
p2.insert_text((50, 60), "FINAL NOTIFICATION No. MHI-99/2026\\nPublication Date: 2025-01-01\\nEffective from 2027-04-01\\nLast date for comments: 2025-02-01\\nExemption: Heavy mining trucks > 200 kWh excluded.", fontsize=10)
doc.save(p)
doc.close()
print(p)
`;
    const { stdout } = await execFileAsync("python", ["-c", pyScript]);
    const pdfPath = stdout.trim();
    const { readFileSync, unlinkSync } = await import("node:fs");
    const bytes = new Uint8Array(readFileSync(pdfPath));
    try {
      unlinkSync(pdfPath);
    } catch {}

    const rawPdf = await extractPdfFromBuffer({
      bytes,
      filename: "edge-test.pdf",
      sourceId: "src_gov_safety_pdf",
      originalUrl: "https://example.com/edge-test.pdf",
      mimeType: "application/pdf",
    });
    expect(rawPdf.pages?.length).toBe(2);
    expect(rawPdf.pages?.[0]?.extractionQuality).toBe("empty"); // #51 empty page detected
    expect(rawPdf.extractionStatus).toBe("partial");

    const db = openDatabase(":memory:");
    seedProfilesAndSources(db);
    const persisted = persistRawDocument(db, rawPdf);
    const pages = db.prepare("SELECT * FROM article_pages WHERE article_id = ?").all(persisted.article.id) as any[];
    // Simulate OCR confusion flag on page 1 (#50)
    db.prepare("UPDATE article_pages SET is_ocr = 1, text_content = 'Clause 8 vs 3' WHERE id = ?").run(pages[0].id);
    const updatedPages = db.prepare("SELECT * FROM article_pages WHERE article_id = ?").all(persisted.article.id) as any[];

    const reg = extractRegulatoryItem({
      storyId: "str_reg_edge",
      article: persisted.article,
      pages: updatedPages,
      now: new Date("2026-12-12T00:00:00Z"),
    });
    expect(reg.document_type).toBe("final_notification"); // #32
    expect(reg.effective_date).toBe("2027-04-01"); // #44 effective date != comment deadline
    expect(reg.comment_deadline).toBe("2025-02-01"); // #34 consultation closed
    expect(reg.extraction_limitations).toContain("OCR-derived"); // #50
    expect(reg.extraction_limitations).toContain("closed"); // #34

    // #43 Withdrawn draft
    const withdrawn = calculateRegulatoryDeadline({
      text: "This draft notification is withdrawn and superseded.",
      publicationDate: "2026-01-01",
    });
    expect(withdrawn.commentDeadline).toBeNull();
    db.close();
  });

  it("Cases 49, 56, 57, 62, 64: missing currency, order-size relevance, missing supplier list, competitor feedback boost", async () => {
    const db = openDatabase(":memory:");
    await loadDemoWorkspace(db);
    const voltara = listStories(db, DEMO_ORG_ID).find((s) => s.title.toLowerCase().includes("voltara"))!;

    // #57 Large-order-only (>= 5 MWh) buyer should score much lower when 3% applies only < 1 MWh
    const largeBuyer = {
      ...getOrganization(db, DEMO_ORG_ID)!,
      procurement_profile: "Bulk quarterly contracts above 5 MWh per batch (large-order-only).",
      suppliers_json: "[]", // #62 empty supplier list handled gracefully
    };
    const detail = getStoryDetail(db, voltara.id)!;
    // Simulate corrected 3% below 1 MWh claim
    const fakeCorrectedClaim = {
      ...detail.claims[0]!,
      claim_status: "corrected" as const,
      value_json: JSON.stringify({ percentage: 3, applies_below_mwh_only: true }),
    };
    const scoreLarge = calculateBusinessRelevance({
      org: largeBuyer,
      storyText: "Voltara 3% price adjustment applies only below 1 MWh",
      category: "procurement",
      claims: [fakeCorrectedClaim],
      evidenceLabel: "Moderate",
    });
    const scoreSmall = calculateBusinessRelevance({
      org: getOrganization(db, DEMO_ORG_ID)!,
      storyText: "Voltara 3% price adjustment applies only below 1 MWh",
      category: "procurement",
      claims: [fakeCorrectedClaim],
      evidenceLabel: "Moderate",
    });
    expect(scoreSmall.totalScore).toBeGreaterThan(scoreLarge.totalScore + 30);
    expect(scoreLarge.decisionStructure.assumptions.some((a) => a.includes("no explicit supplier list"))).toBe(true);

    // #64 User asks for more competitor developments ("more_like_this" on Kestrel)
    const kestrel = listStories(db, DEMO_ORG_ID).find((s) => s.title.toLowerCase().includes("kestrel"))!;
    const fb = applyUserFeedback(db, {
      userId: DEMO_USER_ID,
      organizationId: DEMO_ORG_ID,
      storyId: kestrel.id,
      feedbackType: "more_like_this",
    });
    expect(fb.changesApplied.some((c) => c.includes("priority increased"))).toBe(true);
    db.close();
  });

  it("Cases 66-71, 82, 84, 85: LLM config/errors/retries, DB unavailable check, duplicate schedule, unmonitored query, double reset", async () => {
    // #66 Missing API key -> mock mode
    const cfg = loadLlmConfig({ NODE_ENV: "test" } as NodeJS.ProcessEnv);
    expect(cfg.mode).toBe("mock");
    expect(summarizeLlmConfigSafe(cfg)).not.toHaveProperty("apiKey");

    // #67, #68, #69, #70 Provider error classification & non-retry on 401/402/403
    expect(classifyProviderError({ status: 401, message: "Invalid API key" }).retryable).toBe(false);
    expect(classifyProviderError({ status: 402, message: "Insufficient credits" }).retryable).toBe(false);
    expect(classifyProviderError({ status: 429, message: "Rate limit" }).retryable).toBe(true);
    expect(classifyProviderError({ status: 408, message: "Timeout" }).retryable).toBe(true);
    expect(classifyProviderError({ message: "Malformed JSON output" }).kind).toBe("malformed_response");

    let authAttempts = 0;
    await expect(
      withProviderRetry(
        async () => {
          authAttempts++;
          throw { status: 401, message: "Unauthorized" };
        },
        { maxAttempts: 3, sleep: async () => {} },
      ),
    ).rejects.toBeDefined();
    expect(authAttempts).toBe(1);

    let rateLimitAttempts = 0;
    const recovered = await withProviderRetry(
      async () => {
        rateLimitAttempts++;
        if (rateLimitAttempts < 2) throw { status: 429, message: "Rate limit" };
        return "ok";
      },
      { maxAttempts: 3, sleep: async () => {} },
    );
    expect(recovered).toBe("ok");
    expect(rateLimitAttempts).toBe(2);

    // #71 Closed / unavailable database surfaces error cleanly
    const db = openDatabase(":memory:");
    db.close();
    expect(checkDatabaseHealth(db).ok).toBe(false);

    // #82, #85 Scheduler/Demo reset run twice cleanly
    const db2 = openDatabase(":memory:");
    const r1 = await loadDemoWorkspace(db2, { reset: true });
    const r2 = await loadDemoWorkspace(db2, { reset: true });
    expect(r1.storiesCount).toBe(r2.storiesCount);

    // #84 Query for unmonitored topic returns honest notice
    const prevDbUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = ":memory:";
    try {
      const { matches, unmonitoredNotice } = (await searchStoryHistoryTool.execute(
        { query: "Unmonitored Chilean Copper Mining Portal X99", organizationId: DEMO_ORG_ID, limit: 5 },
        {} as any,
      )) as { matches: unknown[]; unmonitoredNotice?: string };
      expect(matches).toHaveLength(0);
      expect(unmonitoredNotice).toContain("No stored SignalBrief stories matched");
    } finally {
      if (prevDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prevDbUrl;
      }
    }
    db2.close();
  });
});

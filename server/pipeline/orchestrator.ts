import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { withTransaction } from "../database/connection.js";
import {
  appendAuditLog,
  appendStoryEvent,
  createId,
  getArticlePages,
  getOrganization,
  getSource,
  getStoryDetail,
  insertClaim,
  insertClaimEvidence,
  insertRegulatoryItem,
  linkStoryArticle,
  nowIso,
  updateStoryAssessment,
  upsertStory,
} from "../database/repositories.js";
import type { ArticleRecord, StoryRecord } from "../domain/types.js";
import { extractClaimsFromArticle, detectHeadlineBodyMismatch } from "../claims/extractor.js";
import { findBestStoryMatch, isCorrectionLikeDocument } from "../clustering/clusterer.js";
import { applyCorrectionTransaction, syncStoryOpenLoop } from "../corrections/engine.js";
import { BACKGROUND_NOISE_ARTICLES, TUESDAY_DEMO_DOCUMENTS, type DemoFixtureDocument } from "../demo/fixtures.js";
import { seedProfilesAndSources, seedValidatedLivePublicSources } from "../demo/seed.js";
import { DEMO_ORG_ID } from "../demo/sources.js";
import { extractPdfFromBuffer } from "../ingestion/adapters/pdf-adapter.js";
import { persistRawDocument } from "../ingestion/service.js";
import type { RawDocument } from "../ingestion/types.js";
import { canonicalizeUrl, detectLanguage } from "../normalization/normalize.js";
import { calculateBusinessRelevance } from "../ranking/scorer.js";
import { extractRegulatoryItem } from "../regulatory/analyzer.js";
import { assessStoryEvidence, formatWhatWouldChangeThis } from "../verification/verifier.js";
import { generateMorningBriefing } from "../briefing/generator.js";
import { enrichLiveIngestedStory, generateArticleSemanticEnrichment } from "../llm/enrichment.js";

function inferCategory(text: string): string {
  const lower = text.toLowerCase();
  if (/(sb-evb-204|sbn-9902|sb-reg-27|ais-156|ais 156|is 17855|bis-ted|draft amendment|draft for public consultation|notification no|regulation|cdsco|fssai)/i.test(lower)) {
    return "regulation";
  }
  if (/(vp-2611-c|thermal runaway|thermal defect|battery recall|product recall|safety recall)/i.test(lower)) return "safety";
  if (/(voltara|lithium|लिथियम|lfp|cathode|price|pricing)/i.test(lower)) return "procurement";
  return "market";
}

export function processArticleIntoIntelligence(
  db: DatabaseSync,
  organizationId: string,
  article: ArticleRecord,
): {
  storyId: string;
  action: "created_story" | "merged_into_story" | "applied_correction" | "needs_review";
} {
  const org = getOrganization(db, organizationId);
  if (!org) throw new Error(`Organization not found: ${organizationId}`);

  // Skip if article already linked to a story
  const existingLink = db
    .prepare("SELECT story_id FROM story_articles WHERE article_id = ? LIMIT 1")
    .get(article.id) as unknown as { story_id: string } | undefined;
  if (existingLink) {
    return { storyId: existingLink.story_id, action: "merged_into_story" };
  }

  const source = getSource(db, article.source_id);
  const match = findBestStoryMatch(db, organizationId, article);
  const isCorrection = isCorrectionLikeDocument(article.title, article.body_text);

  if (match && (match.decision === "merge" || match.decision === "review")) {
    if (isCorrection || match.relationshipType === "correction") {
      applyCorrectionTransaction(db, {
        storyId: match.storyId,
        correctingArticle: article,
      });
      return { storyId: match.storyId, action: "applied_correction" };
    }

    return withTransaction(db, () => {
      const ts = article.published_at ?? article.first_seen_at;
      const extracted = extractClaimsFromArticle(article, { authorityTier: source?.authority_tier });
      const mismatch = detectHeadlineBodyMismatch(article.title, article.body_text);

      linkStoryArticle(db, {
        storyId: match.storyId,
        articleId: article.id,
        relationshipType: match.relationshipType,
        similarityScore: match.score,
        rationale: match.rationale,
        createdAt: ts,
      });

      for (const c of extracted) {
        const claimRow = insertClaim(db, {
          id: createId("clm"),
          story_id: match.storyId,
          claim_text: c.claimText,
          subject: c.subject,
          predicate: c.predicate,
          claim_type: c.claimType,
          claim_status: c.claimStatus,
          value_json: JSON.stringify(c.value),
          applicability_text: c.applicabilityText,
          valid_from: c.validFrom,
          valid_to: c.validTo,
          created_at: ts,
          supersedes_claim_id: null,
        });

        insertClaimEvidence(db, {
          id: createId("ev"),
          claim_id: claimRow.id,
          article_id: article.id,
          quoted_text: c.quotedText,
          page_number: c.pageNumber,
          section_heading: c.sectionHeading,
          paragraph_index: c.paragraphIndex,
          evidence_type: c.evidenceType,
          source_independence_group: c.sourceIndependenceGroup,
          upstream_origin: c.upstreamOrigin,
          independence_confidence: c.independenceConfidence,
          supports_or_refutes: "supports",
          created_at: ts,
        });
      }

      appendStoryEvent(db, {
        story_id: match.storyId,
        event_type: match.relationshipType === "repetition" ? "repeated_source_linked" : "corroboration_linked",
        title:
          match.relationshipType === "repetition"
            ? `Linked repeated-lineage report: ${source?.name ?? article.source_id}`
            : `Linked related article: ${source?.name ?? article.source_id}`,
        description: mismatch.mismatch
          ? `${match.rationale}. Flagged headline/body mismatch: ${mismatch.reason}`
          : match.rationale,
        article_id: article.id,
        occurred_at: ts,
      });

      const detail = getStoryDetail(db, match.storyId)!;
      const previousEvidenceLabel = detail.story.evidence_label;
      const mismatchReasons = detail.articles
        .map((a) => detectHeadlineBodyMismatch(a.title, a.body_text))
        .filter((m) => m.mismatch && m.reason)
        .map((m) => m.reason!);

      const evidenceAssess = assessStoryEvidence({
        claims: detail.claims,
        evidence: detail.evidence,
        headlineMismatches: mismatchReasons,
        extractionQualities: detail.articles.map((a) => a.extraction_quality),
      });

      const relevance = calculateBusinessRelevance({
        org,
        storyText: `${detail.story.title}\n${detail.articles.map((a) => `${a.title}\n${a.body_text}`).join("\n")}`,
        category: detail.story.category,
        claims: detail.claims,
        evidenceLabel: evidenceAssess.label,
      });

      updateStoryAssessment(db, {
        storyId: match.storyId,
        relevanceScore: relevance.totalScore,
        relevanceBreakdown: relevance.breakdown,
        relevanceExplanation: relevance.explanation,
        evidenceLabel: evidenceAssess.label,
        evidenceExplanation: evidenceAssess.explanation,
        missingEvidence: evidenceAssess.missingEvidence,
        recommendedAction: relevance.recommendedAction,
        status: match.decision === "review" ? "needs_review" : detail.story.status,
        safetyWatch: relevance.safetyWatch ? 1 : 0,
        lastUpdatedAt: ts,
      });

      const activeClaimAfter =
        detail.claims.find((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted") ??
        detail.claims[0];
      syncStoryOpenLoop(db, {
        organizationId,
        storyId: match.storyId,
        storyTitle: detail.story.title,
        targetSupplier: activeClaimAfter?.subject ?? null,
        conditionText: formatWhatWouldChangeThis({
          evidenceLabel: evidenceAssess.label,
          missingEvidence: evidenceAssess.missingEvidence,
          subject: activeClaimAfter?.subject,
          isRegulatory: detail.regulatoryItems.length > 0 || detail.story.category === "regulation",
        }),
        evidenceLabel: evidenceAssess.label,
      });

      if (
        previousEvidenceLabel !== evidenceAssess.label &&
        (previousEvidenceLabel === "Unverified" || previousEvidenceLabel === "Low") &&
        (evidenceAssess.label === "Moderate" ||
          evidenceAssess.label === "High" ||
          evidenceAssess.label === "Disputed")
      ) {
        const outcomeTag = evidenceAssess.label === "Disputed" ? "Disputed / Contradicted" : "Confirmed / Corroborated";
        const transitionMsg = `${detail.story.title} moved from ${previousEvidenceLabel} to ${evidenceAssess.label} (${outcomeTag}) after receiving evidence from ${source?.name ?? article.source_id}. ${evidenceAssess.explanation}`;
        appendStoryEvent(db, {
          story_id: match.storyId,
          event_type: "evidence_status_changed",
          title: `Evidence moved: ${previousEvidenceLabel} -> ${evidenceAssess.label}`,
          description: transitionMsg,
          article_id: article.id,
          occurred_at: ts,
        });
        db.prepare(
          `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
           VALUES (?, ?, ?, NULL, 'evidence_transition_alert', 'Rohan Mehta', ?, ?, 'pending_approval', ?, ?, ?)`,
        ).run(
          createId("notif"),
          organizationId,
          match.storyId,
          `Evidence Updated (${previousEvidenceLabel} -> ${evidenceAssess.label}): ${detail.story.title}`,
          transitionMsg,
          JSON.stringify({ previousEvidenceLabel, newEvidenceLabel: evidenceAssess.label, articleId: article.id }),
          ts,
          ts,
        );
      }

      return {
        storyId: match.storyId,
        action: match.decision === "review" ? "needs_review" : "merged_into_story",
      };
    });
  }

  // Create new story
  return withTransaction(db, () => {
    const ts = article.published_at ?? article.first_seen_at;
    const category = inferCategory(`${article.title}\n${article.body_text}`);
    const storyId = createId("str");
    const extracted = extractClaimsFromArticle(article, { authorityTier: source?.authority_tier });
    const mismatch = detectHeadlineBodyMismatch(article.title, article.body_text);
    const pages = getArticlePages(db, article.id);

    const storyTitle = article.translated_title
      ? `${article.translated_title}`
      : article.title;

    const initialStory: StoryRecord = {
      id: storyId,
      organization_id: organizationId,
      title: storyTitle,
      canonical_summary: extracted[0]?.claimText ?? article.body_text.slice(0, 240),
      category,
      status: "developing",
      first_seen_at: ts,
      last_updated_at: ts,
      relevance_score: 0,
      relevance_breakdown_json: "{}",
      relevance_explanation: "",
      evidence_label: "Unverified",
      evidence_explanation: "",
      missing_evidence_json: "[]",
      urgency: "normal",
      novelty_score: 7,
      recommended_action: "monitor next notification",
      safety_watch: 0,
      is_demo_data: article.is_demo_data,
    };

    upsertStory(db, initialStory);
    linkStoryArticle(db, {
      storyId,
      articleId: article.id,
      relationshipType: "initial_report",
      similarityScore: 1,
      rationale: "Initial source report creating story cluster.",
      createdAt: ts,
    });

    for (const c of extracted) {
      const claimRow = insertClaim(db, {
        id: createId("clm"),
        story_id: storyId,
        claim_text: c.claimText,
        subject: c.subject,
        predicate: c.predicate,
        claim_type: c.claimType,
        claim_status: c.claimStatus,
        value_json: JSON.stringify(c.value),
        applicability_text: c.applicabilityText,
        valid_from: c.validFrom,
        valid_to: c.validTo,
        created_at: ts,
        supersedes_claim_id: null,
      });

      insertClaimEvidence(db, {
        id: createId("ev"),
        claim_id: claimRow.id,
        article_id: article.id,
        quoted_text: c.quotedText,
        page_number: c.pageNumber,
        section_heading: c.sectionHeading,
        paragraph_index: c.paragraphIndex,
        evidence_type: c.evidenceType,
        source_independence_group: c.sourceIndependenceGroup,
        upstream_origin: c.upstreamOrigin,
        independence_confidence: c.independenceConfidence,
        supports_or_refutes: "supports",
        created_at: ts,
      });
    }

    if (category === "regulation" || source?.source_type === "pdf") {
      const regItem = extractRegulatoryItem({ storyId, article, pages });
      insertRegulatoryItem(db, regItem);
    }

    appendStoryEvent(db, {
      story_id: storyId,
      event_type: "story_created",
      title: `Story opened from ${source?.name ?? article.source_id}`,
      description: extracted[0]?.claimText ?? article.title,
      article_id: article.id,
      occurred_at: ts,
    });

    const detail = getStoryDetail(db, storyId)!;
    const evidenceAssess = assessStoryEvidence({
      claims: detail.claims,
      evidence: detail.evidence,
      headlineMismatches: mismatch.mismatch && mismatch.reason ? [mismatch.reason] : [],
      extractionQualities: [article.extraction_quality],
    });

    const relevance = calculateBusinessRelevance({
      org,
      storyText: `${article.title}\n${article.body_text}\n${article.translated_summary ?? ""}`,
      category,
      claims: detail.claims,
      evidenceLabel: evidenceAssess.label,
    });

    updateStoryAssessment(db, {
      storyId,
      relevanceScore: relevance.totalScore,
      relevanceBreakdown: relevance.breakdown,
      relevanceExplanation: relevance.explanation,
      evidenceLabel: evidenceAssess.label,
      evidenceExplanation: evidenceAssess.explanation,
      missingEvidence: evidenceAssess.missingEvidence,
      recommendedAction: relevance.recommendedAction,
      status: category === "safety" ? "active" : "developing",
      safetyWatch: relevance.safetyWatch ? 1 : 0,
      lastUpdatedAt: ts,
    });

    const initialClaim = detail.claims[0];
    syncStoryOpenLoop(db, {
      organizationId,
      storyId,
      storyTitle,
      targetSupplier: initialClaim?.subject ?? null,
      conditionText: formatWhatWouldChangeThis({
        evidenceLabel: evidenceAssess.label,
        missingEvidence: evidenceAssess.missingEvidence,
        subject: initialClaim?.subject,
        isRegulatory: category === "regulation" || source?.source_type === "pdf",
      }),
      evidenceLabel: evidenceAssess.label,
    });

    if (relevance.recommendedAction === "monitor next notification" && (evidenceAssess.label === "Unverified" || evidenceAssess.label === "Low")) {
      db.prepare(
        `INSERT INTO watchlist (id, organization_id, story_id, topic_name, reason, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'watching', ?)`,
      ).run(createId("wl"), organizationId, storyId, storyTitle, evidenceAssess.explanation, ts);
    }

    appendAuditLog(db, {
      actor: "pipeline",
      event_type: "story_clustered",
      entity_type: "story",
      entity_id: storyId,
      details: { articleId: article.id, category, evidenceLabel: evidenceAssess.label, relevanceScore: relevance.totalScore },
      created_at: ts,
    });

    return { storyId, action: "created_story" };
  });
}

async function fixtureToRawDocument(fixture: DemoFixtureDocument): Promise<RawDocument> {
  // If this is the demo regulatory PDF and the real 24-page PDF file exists, extract pages via PyMuPDF
  // when Python is available; fall back cleanly to the embedded fixture pages in serverless environments.
  if (fixture.id === "demo-art-3") {
    const pdfPath = resolve(process.cwd(), "data", "demo", "bis-draft-battery-safety-amendment-2026.pdf");
    if (existsSync(pdfPath)) {
      try {
        const pdfBytes = new Uint8Array(readFileSync(pdfPath));
        const extracted = await extractPdfFromBuffer({
          bytes: pdfBytes,
          filename: "bis-draft-battery-safety-amendment-2026.pdf",
          sourceId: fixture.sourceId,
          originalUrl: fixture.url,
          canonicalUrl: canonicalizeUrl(fixture.url),
          titleOverride: fixture.title,
          mimeType: "application/pdf",
        });
        return {
          ...extracted,
          publishedAt: fixture.publishedAt,
          author: fixture.author,
          bodyText: `${fixture.body}\n\n${extracted.bodyText}`,
        };
      } catch {
        // PyMuPDF/Python unavailable (e.g. Vercel Node.js runtime); fall through to fixture.pdfPages
      }
    }
  }

  const lang = detectLanguage(`${fixture.title}\n${fixture.body}`);
  return {
    sourceId: fixture.sourceId,
    originalUrl: fixture.url,
    canonicalUrl: canonicalizeUrl(fixture.url),
    title: fixture.title,
    bodyText: fixture.body,
    originalLanguage: fixture.language ?? (lang.language === "unknown" ? "en" : lang.language),
    author: fixture.author,
    publishedAt: fixture.publishedAt,
    fetchedAt: fixture.publishedAt,
    contentType: fixture.sourceType === "pdf" ? "application/pdf" : "text/html",
    extractionStatus: "success",
    extractionQuality: "high",
    isPaywalled: false,
    metadata: {
      fixtureId: fixture.id,
      upstreamHint: fixture.upstreamHint ?? null,
    },
    pages: fixture.pdfPages?.map((p) => ({
      pageNumber: p.pageNumber,
      sectionHeading: p.sectionHeading,
      textContent: p.textContent,
      tables: [],
      isOcr: false,
      extractionQuality: "high",
    })),
  };
}

export async function loadDemoWorkspace(db: DatabaseSync, options: { reset?: boolean } = {}): Promise<{
  organizationId: string;
  articlesIngested: number;
  storiesCount: number;
  briefingId: string;
  alreadyLoaded: boolean;
}> {
  if (options.reset) {
    db.exec(`
      DELETE FROM notification_outbox;
      DELETE FROM user_feedback;
      DELETE FROM watchlist;
      DELETE FROM briefings;
      DELETE FROM corrections;
      DELETE FROM regulatory_items;
      DELETE FROM story_events;
      DELETE FROM claim_evidence;
      DELETE FROM claims;
      DELETE FROM story_articles;
      DELETE FROM stories;
      DELETE FROM article_pages;
      DELETE FROM article_snapshots;
      DELETE FROM articles;
      DELETE FROM source_fetch_logs;
      DELETE FROM ingestion_runs;
    `);
  }

  seedProfilesAndSources(db);
  seedValidatedLivePublicSources(db, DEMO_ORG_ID);

  // Idempotency check: if demo morning briefing already exists and reset is false, return cleanly
  // (auto-reset if stale pre-Part-1..3 fixtures or briefings without droppedItems/openLoops remain)
  const existingStories = db
    .prepare("SELECT id FROM stories WHERE organization_id = ?")
    .all(DEMO_ORG_ID) as Array<{ id: string }>;
  const existingBriefings = db
    .prepare("SELECT id, content_json FROM briefings WHERE organization_id = ? ORDER BY version DESC LIMIT 1")
    .all(DEMO_ORG_ID) as Array<{ id: string; content_json: string }>;
  const hasLegacyRegulatory = Boolean(
    db.prepare("SELECT id FROM regulatory_items WHERE document_number = 'BIS-TED-27/2026-DRAFT' LIMIT 1").get(),
  );
  const latestHasUpgradedBriefFields =
    existingBriefings.length > 0 &&
    (() => {
      try {
        const parsed = JSON.parse(existingBriefings[0]!.content_json) as Record<string, unknown>;
        return Array.isArray(parsed.droppedItems) && Array.isArray(parsed.openLoops);
      } catch {
        return false;
      }
    })();

  if (!options.reset && !hasLegacyRegulatory && latestHasUpgradedBriefFields && existingStories.length >= 6 && existingBriefings.length > 0) {
    const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM articles").get() as { cnt: number };
    return {
      organizationId: DEMO_ORG_ID,
      articlesIngested: countRow.cnt,
      storiesCount: existingStories.length,
      briefingId: existingBriefings[0]!.id,
      alreadyLoaded: true,
    };
  }

  if (!options.reset && (hasLegacyRegulatory || (existingStories.length > 0 && !latestHasUpgradedBriefFields))) {
    db.exec(`
      DELETE FROM notification_outbox;
      DELETE FROM user_feedback;
      DELETE FROM watchlist;
      DELETE FROM briefings;
      DELETE FROM corrections;
      DELETE FROM regulatory_items;
      DELETE FROM story_events;
      DELETE FROM claim_evidence;
      DELETE FROM claims;
      DELETE FROM story_articles;
      DELETE FROM stories;
      DELETE FROM article_pages;
      DELETE FROM article_snapshots;
      DELETE FROM articles;
      DELETE FROM source_fetch_logs;
      DELETE FROM ingestion_runs;
    `);
    seedProfilesAndSources(db);
    seedValidatedLivePublicSources(db, DEMO_ORG_ID);
  }

  const runId = createId("run");
  const startTs = nowIso();
  db.prepare(
    `INSERT INTO ingestion_runs (id, organization_id, trigger_type, status, started_at, sources_checked, sources_failed, articles_ingested, duplicates_skipped, stories_updated)
     VALUES (?, ?, 'demo_load', 'running', ?, 50, 3, 0, 0, 0)`,
  ).run(runId, DEMO_ORG_ID, startTs);

  const morningDocs = [
    ...TUESDAY_DEMO_DOCUMENTS.filter((d) => !d.isEveningTrigger),
    ...BACKGROUND_NOISE_ARTICLES,
  ];

  let ingested = 0;
  let duplicates = 0;
  for (const fixture of morningDocs) {
    const raw = await fixtureToRawDocument(fixture);
    const res = persistRawDocument(db, raw, { isDemoData: true });
    if (res.status === "inserted") ingested++;
    else duplicates++;
    processArticleIntoIntelligence(db, DEMO_ORG_ID, res.article);
  }

  const briefing = generateMorningBriefing(db, DEMO_ORG_ID);
  const storiesAfter = db.prepare("SELECT COUNT(*) AS cnt FROM stories WHERE organization_id = ?").get(DEMO_ORG_ID) as { cnt: number };

  db.prepare(
    `UPDATE ingestion_runs
     SET status = 'completed', finished_at = ?, articles_ingested = ?, duplicates_skipped = ?, stories_updated = ?
     WHERE id = ?`,
  ).run(nowIso(), ingested, duplicates, storiesAfter.cnt, runId);

  return {
    organizationId: DEMO_ORG_ID,
    articlesIngested: ingested,
    storiesCount: storiesAfter.cnt,
    briefingId: briefing.id,
    alreadyLoaded: false,
  };
}

export async function simulateEveningVoltaraCorrection(db: DatabaseSync): Promise<{
  storyId: string;
  correctionResult: ReturnType<typeof applyCorrectionTransaction>;
  newBriefingId: string;
}> {
  const eveningFixture = TUESDAY_DEMO_DOCUMENTS.find((d) => d.isEveningTrigger);
  if (!eveningFixture) {
    throw new Error("Evening Voltara correction fixture not found");
  }

  const raw = await fixtureToRawDocument(eveningFixture);
  const res = persistRawDocument(db, raw, { isDemoData: true });
  const outcome = processArticleIntoIntelligence(db, DEMO_ORG_ID, res.article);

  const newBriefing = generateMorningBriefing(db, DEMO_ORG_ID, {
    amendmentNote: "6 PM Correction Update: Voltara LFP price adjustment revised from 8% to 3% (<1 MWh orders only).",
  });

  const corrRow = db
    .prepare("SELECT id, old_claim_id, new_claim_id, change_summary FROM corrections WHERE story_id = ? ORDER BY detected_at DESC LIMIT 1")
    .get(outcome.storyId) as unknown as { id: string; old_claim_id: string; new_claim_id: string; change_summary: string } | undefined;

  return {
    storyId: outcome.storyId,
    correctionResult: {
      applied: outcome.action === "applied_correction",
      duplicateSkipped: outcome.action !== "applied_correction",
      correctionId: corrRow?.id,
      oldClaimId: corrRow?.old_claim_id,
      newClaimId: corrRow?.new_claim_id,
      changeSummary: corrRow?.change_summary ?? "Voltara 6 PM correction processed.",
    },
    newBriefingId: newBriefing.id,
  };
}

export async function processArticleIntoIntelligenceAsync(
  db: DatabaseSync,
  organizationId: string,
  article: ArticleRecord,
  options: { useLlm?: boolean } = { useLlm: true },
): Promise<{
  storyId: string;
  action: "created_story" | "merged_into_story" | "applied_correction" | "needs_review";
  llmEnriched: boolean;
}> {
  if (!options.useLlm) {
    const out = processArticleIntoIntelligence(db, organizationId, article);
    return { ...out, llmEnriched: false };
  }

  const semantic = await generateArticleSemanticEnrichment(db, organizationId, article);
  if (semantic?.isCorrection && semantic.matchedExistingStoryId) {
    const matchedStory = db
      .prepare("SELECT id FROM stories WHERE id = ? AND organization_id = ? LIMIT 1")
      .get(semantic.matchedExistingStoryId, organizationId) as { id: string } | undefined;
    if (matchedStory) {
      applyCorrectionTransaction(db, {
        storyId: matchedStory.id,
        correctingArticle: article,
      });
      await enrichLiveIngestedStory(db, organizationId, matchedStory.id, article, semantic);
      return { storyId: matchedStory.id, action: "applied_correction", llmEnriched: true };
    }
  }

  const out = processArticleIntoIntelligence(db, organizationId, article);
  if (semantic && out.action === "created_story") {
    await enrichLiveIngestedStory(db, organizationId, out.storyId, article, semantic);
    return { ...out, llmEnriched: true };
  }

  return { ...out, llmEnriched: Boolean(semantic) };
}

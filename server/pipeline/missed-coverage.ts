import type { DatabaseSync } from "node:sqlite";
import {
  appendAuditLog,
  createId,
  getOrganization,
  getStoryDetail,
  listArticlesByOrg,
  listStories,
  nowIso,
  upsertOrganization,
  upsertSource,
} from "../database/repositories.js";
import { extractPrimaryEntity } from "../claims/extractor.js";
import { tokenizeNormalized } from "../clustering/clusterer.js";
import { HtmlAdapter } from "../ingestion/adapters/html-adapter.js";
import { buildManualDocument } from "../ingestion/adapters/manual-adapter.js";
import { PdfAdapter } from "../ingestion/adapters/pdf-adapter.js";
import { RssAdapter } from "../ingestion/adapters/rss-adapter.js";
import { TelegramPublicAdapter } from "../ingestion/adapters/telegram-public-adapter.js";
import { persistRawDocument } from "../ingestion/service.js";
import { canonicalizeUrl } from "../normalization/normalize.js";
import { processArticleIntoIntelligenceAsync } from "./orchestrator.js";

export interface MissedCoverageResult {
  readonly verdict: "already_seen" | "filtered_out" | "never_covered_source";
  readonly explanation: string;
  readonly fixApplied: string;
  readonly storyId: string | null;
  readonly addedSourceId: string | null;
}

export async function investigateForwardedNews(
  db: DatabaseSync,
  params: {
    organizationId: string;
    forwardedTextOrUrl: string;
    title?: string;
    sourceName?: string;
    unmuteIfFiltered?: boolean;
  },
): Promise<MissedCoverageResult> {
  const org = getOrganization(db, params.organizationId);
  if (!org) {
    throw new Error(`Organization not found: ${params.organizationId}`);
  }

  const rawInput = params.forwardedTextOrUrl.trim();
  const isUrl = /^https?:\/\//i.test(rawInput);
  const ts = nowIso();

  let inputTitle = params.title?.trim() || rawInput.split(/\n|[.!?]/)[0]?.slice(0, 120) || "Forwarded news item";
  let inputBody = rawInput;
  let canonicalUrl = "";
  let fetchedDomain: string | null = null;
  let fetchedAdapterDoc: Awaited<ReturnType<HtmlAdapter["fetch"]>>["documents"][number] | null = null;

  if (isUrl) {
    try {
      canonicalUrl = canonicalizeUrl(rawInput);
      fetchedDomain = new URL(canonicalUrl).hostname.replace(/^www\./i, "");
      const adapter = /(?:^|\.)t\.me\//i.test(canonicalUrl)
        ? new TelegramPublicAdapter()
        : canonicalUrl.toLowerCase().endsWith(".pdf")
          ? new PdfAdapter()
          : /feed|rss|\.xml|news\.google\.com\/rss/i.test(canonicalUrl)
            ? new RssAdapter()
            : new HtmlAdapter();
      const fetched = await adapter.fetch({
        id: "src_forwarded_probe",
        organizationId: params.organizationId,
        name: params.sourceName || fetchedDomain || "Forwarded URL",
        sourceType: adapter.type,
        url: canonicalUrl,
        feedUrl: adapter.type === "rss" ? canonicalUrl : null,
      });
      if (fetched.ok && fetched.documents[0]) {
        fetchedAdapterDoc = fetched.documents[0];
        inputTitle = fetchedAdapterDoc.title || inputTitle;
        inputBody = fetchedAdapterDoc.bodyText || inputBody;
      }
    } catch {
      // Keep raw URL string for lookup/manual ingest if remote fetch fails or test fixture URL
    }
  }

  // 1. Check whether this URL or topic/entity was already ingested into SQLite
  const existingArticles = listArticlesByOrg(db, params.organizationId);
  const matchedArticle = canonicalUrl
    ? existingArticles.find((a) => a.canonical_url === canonicalUrl)
    : undefined;

  const queryTokens = tokenizeNormalized(`${inputTitle} ${inputBody}`);
  const primaryEntity = extractPrimaryEntity(inputTitle, inputBody).toLowerCase();
  const stories = listStories(db, params.organizationId);

  let matchedStory = matchedArticle
    ? stories.find((s) => {
        const d = getStoryDetail(db, s.id);
        return d?.articles.some((a) => a.id === matchedArticle.id);
      })
    : undefined;

  const primaryFirst = primaryEntity.split(/\s+/)[0] ?? "";
  const genericDomainWords = new Set(["cell", "cells", "pack", "packs", "price", "prices", "pune", "bengaluru", "india", "lfp", "nmc", "ev", "battery"]);

  if (!matchedStory) {
    let bestScore = 0;
    for (const s of stories) {
      const sTextLower = `${s.title} ${s.canonical_summary}`.toLowerCase();
      const sTokens = new Set(tokenizeNormalized(sTextLower));
      const specificOverlap = queryTokens.filter((t) => !genericDomainWords.has(t) && sTokens.has(t)).length;
      const totalOverlap = queryTokens.filter((t) => sTokens.has(t)).length;
      const hasNamedEntity = primaryFirst.length >= 3 && primaryEntity !== "industry entity";
      const entityHit = hasNamedEntity && sTextLower.includes(primaryFirst);
      if (hasNamedEntity && !entityHit) {
        continue;
      }
      const score = totalOverlap + (entityHit ? 3 : 0);
      if ((entityHit && (totalOverlap >= 2 || specificOverlap >= 1)) || (!hasNamedEntity && specificOverlap >= 3)) {
        if (score > bestScore) {
          bestScore = score;
          matchedStory = s;
        }
      }
    }
  }

  const ignoredTopics = (() => {
    try {
      return (JSON.parse(org.ignored_topics_json) as string[]).map((x) => x.toLowerCase().trim());
    } catch {
      return [] as string[];
    }
  })();

  if (matchedStory) {
    const combinedLower = `${matchedStory.title} ${matchedStory.canonical_summary}`.toLowerCase();
    const matchedIgnored = ignoredTopics.find((t) => t.length >= 3 && combinedLower.includes(t));

    if (matchedIgnored || (matchedStory.relevance_score < 20 && matchedStory.safety_watch !== 1)) {
      let fixApplied = `Identified filter reason: ${matchedIgnored ? `muted topic "${matchedIgnored}"` : `low relevance score (${matchedStory.relevance_score}/100)`}.`;
      if (params.unmuteIfFiltered !== false && matchedIgnored) {
        const nextIgnored = ignoredTopics.filter((t) => t !== matchedIgnored);
        db.prepare("UPDATE organizations SET ignored_topics_json = ?, updated_at = ? WHERE id = ?").run(
          JSON.stringify(nextIgnored),
          ts,
          org.id,
        );
        fixApplied = `Unmuted "${matchedIgnored}" from ignored topics so tomorrow's brief includes matching updates.`;
      }
      appendAuditLog(db, {
        actor: "agent:missed_coverage",
        event_type: "missed_coverage_diagnosed",
        entity_type: "story",
        entity_id: matchedStory.id,
        details: { verdict: "filtered_out", matchedIgnored: matchedIgnored ?? null, fixApplied },
        created_at: ts,
      });
      return {
        verdict: "filtered_out",
        explanation: `SignalBrief DID see this story ("${matchedStory.title}"), but filtered it out because ${matchedIgnored ? `you previously muted "${matchedIgnored}"` : `its relevance score was ${matchedStory.relevance_score}/100 (${matchedStory.evidence_label})`}.`,
        fixApplied,
        storyId: matchedStory.id,
        addedSourceId: null,
      };
    }

    return {
      verdict: "already_seen",
      explanation: `SignalBrief ALREADY ingested this story ("${matchedStory.title}") with grade ${matchedStory.evidence_label} and relevance ${matchedStory.relevance_score}/100; it was placed outside the Top 3 coffee summary or held for full brief details.`,
      fixApplied: `Confirmed existing coverage (${matchedStory.id}); reply "more" anytime for full details.`,
      storyId: matchedStory.id,
      addedSourceId: null,
    };
  }

  // 2. Missed completely ("never_covered_source"): add uncovered domain/source if external URL + ingest immediately + add monitoring keyword
  let addedSourceId: string | null = null;
  if (isUrl && fetchedDomain) {
    addedSourceId = `src_added_${createId("src").slice(4, 14)}`;
    upsertSource(db, {
      id: addedSourceId,
      organization_id: params.organizationId,
      name: params.sourceName || `${fetchedDomain} (Added via You Missed This)`,
      source_type: fetchedAdapterDoc ? (/t\.me/i.test(canonicalUrl) ? "telegram_public" : "html") : "html",
      url: canonicalUrl,
      feed_url: null,
      language: "en",
      source_category: "industry_website",
      authority_tier: "named_reporting",
      enabled: 1,
      poll_interval_minutes: 60,
      etag: null,
      last_modified: null,
      last_cursor: null,
      last_attempt_at: ts,
      last_success_at: ts,
      last_new_item_at: ts,
      last_error: null,
      consecutive_failures: 0,
      status_mode: "live_public",
      is_demo_data: 0,
      created_at: ts,
      updated_at: ts,
    });
  }

  const rawDoc =
    fetchedAdapterDoc ??
    buildManualDocument({
      sourceId: addedSourceId ?? "src_industry_portal",
      title: inputTitle,
      bodyText: inputBody,
      url: isUrl ? canonicalUrl : undefined,
      sourceTypeLabel: "forwarded_you_missed_this",
    });

  const persisted = persistRawDocument(db, rawDoc, { isDemoData: false });
  const outcome = await processArticleIntoIntelligenceAsync(db, params.organizationId, persisted.article, {
    useLlm: false,
  });

  // Add missed entity/priority so future cycles prioritize it cleanly
  if (primaryEntity && primaryEntity !== "industry entity" && primaryEntity.length >= 3) {
    const priorities = (() => {
      try {
        return JSON.parse(org.strategic_priorities_json) as string[];
      } catch {
        return [] as string[];
      }
    })();
    if (!priorities.some((p) => p.toLowerCase().includes(primaryEntity))) {
      priorities.push(`Monitor updates covering ${primaryEntity}`);
      upsertOrganization(db, { ...org, strategic_priorities_json: JSON.stringify(priorities), updated_at: ts });
    }
  }

  appendAuditLog(db, {
    actor: "agent:missed_coverage",
    event_type: "missed_coverage_diagnosed",
    entity_type: "story",
    entity_id: outcome.storyId,
    details: { verdict: "never_covered_source", addedSourceId, entity: primaryEntity },
    created_at: ts,
  });

  return {
    verdict: "never_covered_source",
    explanation: `SignalBrief never covered that source/item (${fetchedDomain ?? "forwarded text"}). It was not in monitored feeds.`,
    fixApplied: `Ingested immediately into story ${outcome.storyId}${addedSourceId ? `, added ${fetchedDomain} (${addedSourceId}) to active Source Monitor,` : ""} and added monitoring coverage for future briefings.`,
    storyId: outcome.storyId,
    addedSourceId,
  };
}

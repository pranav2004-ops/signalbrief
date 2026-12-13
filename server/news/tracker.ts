import type { DatabaseSync } from "node:sqlite";
import {
  appendAuditLog,
  getOrganization,
  getStoryDetail,
  listTopics,
  nowIso,
  recordSourceFetchStatus,
  upsertSource,
} from "../database/repositories.js";
import type { OrganizationRecord, TopicRecord } from "../domain/types.js";
import { RssAdapter } from "../ingestion/adapters/rss-adapter.js";
import { persistRawDocument } from "../ingestion/service.js";
import type { RawDocument } from "../ingestion/types.js";
import { generateArticleSemanticEnrichment } from "../llm/enrichment.js";
import { loadLlmConfig } from "../llm/config.js";
import { processArticleIntoIntelligence } from "../pipeline/orchestrator.js";
import { mergeDuplicateStoriesInDb } from "../clustering/clusterer.js";

export type NewsScope = "national" | "international" | "targeted";

export interface NewsTrackerFeedDef {
  readonly idSuffix: string;
  readonly name: string;
  readonly scope: NewsScope;
  readonly sourceCategory: string;
  readonly authorityTier: string;
  readonly language: string;
  readonly url: string;
}

export const NATIONAL_NEWS_FEEDS: readonly NewsTrackerFeedDef[] = [
  {
    idSuffix: "ndtv_top",
    name: "NDTV Top Stories",
    scope: "national",
    sourceCategory: "national_news",
    authorityTier: "mainstream_news",
    language: "en",
    url: "https://feeds.feedburner.com/ndtvnews-top-stories",
  },
  {
    idSuffix: "ndtv_business",
    name: "NDTV Profit Business",
    scope: "national",
    sourceCategory: "business_news",
    authorityTier: "mainstream_news",
    language: "en",
    url: "https://feeds.feedburner.com/ndtvprofit-latest",
  },
  {
    idSuffix: "abp_news",
    name: "ABP News",
    scope: "national",
    sourceCategory: "national_news",
    authorityTier: "mainstream_news",
    language: "en",
    url: "https://news.abplive.com/home/feed",
  },
  {
    idSuffix: "economic_times",
    name: "The Economic Times",
    scope: "national",
    sourceCategory: "business_news",
    authorityTier: "mainstream_news",
    language: "en",
    url: "https://economictimes.indiatimes.com/rssfeedstopstories.cms",
  },
  {
    idSuffix: "livemint",
    name: "LiveMint",
    scope: "national",
    sourceCategory: "business_news",
    authorityTier: "mainstream_news",
    language: "en",
    url: "https://www.livemint.com/rss/news",
  },
  {
    idSuffix: "google_news_india",
    name: "Google News India",
    scope: "national",
    sourceCategory: "aggregator",
    authorityTier: "news_aggregator",
    language: "en",
    url: "https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en",
  },
  {
    idSuffix: "google_news_business",
    name: "Google News India Business",
    scope: "national",
    sourceCategory: "aggregator",
    authorityTier: "news_aggregator",
    language: "en",
    url: "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-IN&gl=IN&ceid=IN:en",
  },
];

export const INTERNATIONAL_NEWS_FEEDS: readonly NewsTrackerFeedDef[] = [
  {
    idSuffix: "nyt_world",
    name: "The New York Times World",
    scope: "international",
    sourceCategory: "international_news",
    authorityTier: "mainstream_news",
    language: "en",
    url: "https://rss.nytimes.com/services/xml/rss/nyt/World.xml",
  },
  {
    idSuffix: "nyt_business",
    name: "The New York Times Business",
    scope: "international",
    sourceCategory: "international_news",
    authorityTier: "mainstream_news",
    language: "en",
    url: "https://rss.nytimes.com/services/xml/rss/nyt/Business.xml",
  },
  {
    idSuffix: "bbc_world",
    name: "BBC News World",
    scope: "international",
    sourceCategory: "international_news",
    authorityTier: "mainstream_news",
    language: "en",
    url: "https://feeds.bbci.co.uk/news/world/rss.xml",
  },
];

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export interface CompanyMatchProfile {
  readonly coreKeywords: string[];
  readonly keywords: string[];
  readonly suppliers: string[];
  readonly competitors: string[];
  readonly ignoredTopics: string[];
  readonly strategicPriorities: string[];
  readonly searchQuery: string;
}

const AMBIGUOUS_GENERIC_TERMS = new Set([
  "cell",
  "recall",
  "batch",
  "temperature",
  "thermal",
  "tariff",
  "import duty",
  "tender",
  "supplier",
  "logistics",
  "warehouse",
  "diesel",
  "dairy",
  "bis",
  "2w",
  "3w",
  "oem",
  "india",
  "market",
  "supply chain",
]);

export function buildCompanyMatchProfile(
  org: OrganizationRecord,
  topics: readonly TopicRecord[],
  customQuery?: string,
): CompanyMatchProfile {
  const suppliers = parseJsonStringArray(org.suppliers_json);
  const competitors = parseJsonStringArray(org.competitors_json);
  const ignoredTopics = parseJsonStringArray(org.ignored_topics_json);
  const strategicPriorities = parseJsonStringArray(org.strategic_priorities_json);

  const keywordSet = new Set<string>();
  const coreSet = new Set<string>();

  for (const t of topics) {
    if (!t.is_active) continue;
    for (const kw of parseJsonStringArray(t.keywords_json)) {
      const clean = kw.trim();
      if (clean.length >= 2) {
        keywordSet.add(clean);
        if (!AMBIGUOUS_GENERIC_TERMS.has(clean.toLowerCase())) {
          coreSet.add(clean);
        }
      }
    }
  }

  for (const s of suppliers) {
    keywordSet.add(s);
    coreSet.add(s);
    const first = s.split(/\s+/)[0];
    if (first && first.length >= 4) {
      keywordSet.add(first);
      coreSet.add(first);
    }
  }

  for (const c of competitors) {
    keywordSet.add(c);
    coreSet.add(c);
    const first = c.split(/\s+/)[0];
    if (first && first.length >= 4) {
      keywordSet.add(first);
      coreSet.add(first);
    }
  }

  const industryLower = org.industry.toLowerCase();
  if (industryLower.includes("battery") || industryLower.includes("ev")) {
    for (const k of [
      "ev",
      "electric vehicle",
      "electric two-wheeler",
      "electric scooter",
      "battery",
      "batteries",
      "lithium",
      "lfp",
      "nmc",
      "sodium-ion",
      "solid-state",
      "ais-156",
      "ais 156",
      "ais-038",
      "is 17855",
      "cathode",
      "anode",
      "gigafactory",
      "cell manufacturing",
      "battery pack",
    ]) {
      keywordSet.add(k);
      coreSet.add(k);
    }
    for (const sup of ["supply chain", "bms", "two-wheeler", "charging"]) {
      keywordSet.add(sup);
    }
  } else if (industryLower.includes("cold") || industryLower.includes("pharma")) {
    for (const k of [
      "cold chain",
      "cold-chain",
      "cold storage",
      "reefer",
      "refrigerated",
      "pharma",
      "pharmaceutical",
      "biopharma",
      "vaccine",
      "cdsco",
      "fssai",
      "temperature-controlled",
    ]) {
      keywordSet.add(k);
      coreSet.add(k);
    }
  } else {
    for (const token of org.industry.split(/[\s,/&-]+/)) {
      if (token.length >= 4) {
        keywordSet.add(token);
        coreSet.add(token);
      }
    }
  }

  if (customQuery?.trim()) {
    for (const token of customQuery.trim().split(/\s+/)) {
      if (token.length >= 3) {
        keywordSet.add(token);
        coreSet.add(token);
      }
    }
  }

  const searchQuery =
    customQuery?.trim() ||
    (industryLower.includes("battery") || industryLower.includes("ev")
      ? "EV battery lithium India supply chain"
      : industryLower.includes("cold") || industryLower.includes("pharma")
        ? "cold chain pharma logistics India"
        : `${org.industry} India`);

  return {
    coreKeywords: Array.from(coreSet),
    keywords: Array.from(keywordSet),
    suppliers,
    competitors,
    ignoredTopics,
    strategicPriorities,
    searchQuery,
  };
}

export function buildDynamicSearchFeeds(searchQuery: string): readonly NewsTrackerFeedDef[] {
  const encoded = encodeURIComponent(searchQuery);
  return [
    {
      idSuffix: "google_news_targeted",
      name: "Google News (Company Watch)",
      scope: "targeted",
      sourceCategory: "aggregator",
      authorityTier: "news_aggregator",
      language: "en",
      url: `https://news.google.com/rss/search?q=${encoded}&hl=en-IN&gl=IN&ceid=IN:en`,
    },
    {
      idSuffix: "ms_news_targeted",
      name: "MS News / Bing News (Company Watch)",
      scope: "targeted",
      sourceCategory: "aggregator",
      authorityTier: "news_aggregator",
      language: "en",
      url: `https://www.bing.com/news/search?q=${encoded}&format=rss`,
    },
  ];
}

function matchesKeyword(text: string, kw: string): boolean {
  const kwLower = kw.toLowerCase();
  if (kwLower.length <= 4) {
    const escaped = kwLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b${escaped}\\b`, "i").test(text);
  }
  return text.includes(kwLower);
}

export function evaluateDocumentRelevance(
  doc: Pick<RawDocument, "title" | "bodyText">,
  profile: CompanyMatchProfile,
): { relevant: boolean; matchedSignals: string[]; scoreHint: number } {
  const titleLower = doc.title.toLowerCase();
  const bodyLower = doc.bodyText.toLowerCase();
  const text = `${titleLower}\n${bodyLower}`;

  for (const ignored of profile.ignoredTopics) {
    if (ignored.length > 3 && text.includes(ignored.toLowerCase())) {
      return { relevant: false, matchedSignals: [], scoreHint: 10 };
    }
  }

  const matchedInTitle = profile.coreKeywords.filter((kw) => matchesKeyword(titleLower, kw));
  const matchedCore = profile.coreKeywords.filter((kw) => matchesKeyword(text, kw));
  const matchedAll = profile.keywords.filter((kw) => matchesKeyword(text, kw));
  const uniqueSignals = Array.from(new Set([...matchedCore, ...matchedAll]));

  // Require either a core industry keyword in the headline OR >=2 distinct core keywords in the body
  if (matchedInTitle.length >= 1 || matchedCore.length >= 2) {
    return {
      relevant: true,
      matchedSignals: uniqueSignals.slice(0, 6),
      scoreHint: Math.min(95, 55 + matchedCore.length * 10 + (uniqueSignals.length - matchedCore.length) * 5),
    };
  }

  return { relevant: false, matchedSignals: [], scoreHint: 15 };
}

function buildDeterministicCompanyImpact(
  org: OrganizationRecord,
  title: string,
  matchedSignals: readonly string[],
  sourceName: string,
): string {
  const signalList = matchedSignals.length > 0 ? matchedSignals.join(", ") : org.industry;
  return `${sourceName} highlighted "${title}", which relates to ${signalList} in ${org.industry}. This could influence procurement, compliance, or competitive positioning for ${org.name.replace(/\s*\(Illustrative Fictional Company\)/gi, "")}.`;
}

export function ensureNewsTrackerSources(
  db: DatabaseSync,
  organizationId: string,
  customQuery?: string,
): Array<NewsTrackerFeedDef & { sourceId: string }> {
  const org = getOrganization(db, organizationId);
  if (!org) {
    throw new Error(`Organization not found: ${organizationId}`);
  }
  const topics = listTopics(db, organizationId);
  const profile = buildCompanyMatchProfile(org, topics, customQuery);
  const allDefs = [
    ...NATIONAL_NEWS_FEEDS,
    ...INTERNATIONAL_NEWS_FEEDS,
    ...buildDynamicSearchFeeds(profile.searchQuery),
  ];

  // Remove any previously registered restricted/paywalled news_tracker sources
  db.prepare(
    `DELETE FROM sources
     WHERE organization_id = ?
       AND id LIKE 'src_nt_%'
       AND (id LIKE '%_guardian_business' OR last_error LIKE '%401%' OR last_error LIKE '%403%')`,
  ).run(organizationId);

  const ts = nowIso();
  return allDefs.map((def) => {
    const sourceId = `src_nt_${organizationId}_${def.idSuffix}`;
    upsertSource(db, {
      id: sourceId,
      organization_id: organizationId,
      name: def.name,
      source_type: "rss",
      url: def.url,
      feed_url: def.url,
      language: def.language,
      source_category: def.sourceCategory,
      authority_tier: def.authorityTier,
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
      status_mode: "configured",
      is_demo_data: 0,
      created_at: ts,
      updated_at: ts,
    });
    return { ...def, sourceId };
  });
}

export interface TrackedNewsItem {
  readonly storyId: string;
  readonly articleId: string;
  readonly title: string;
  readonly sourceName: string;
  readonly scope: NewsScope;
  readonly url: string;
  readonly publishedAt: string | null;
  readonly relevanceScore: number;
  readonly evidenceLabel: string;
  readonly whyItMatters: string;
  readonly recommendedAction: string;
  readonly matchedSignals: readonly string[];
}

export interface NewsTrackerResult {
  readonly ok: boolean;
  readonly organizationId: string;
  readonly organizationName: string;
  readonly searchQuery: string;
  readonly sourcesPolled: number;
  readonly sourcesSucceeded: number;
  readonly sourcesFailed: Array<{ name: string; scope: NewsScope; error: string }>;
  readonly articlesScanned: number;
  readonly articlesRelevant: number;
  readonly articlesIngested: number;
  readonly relevantNews: readonly TrackedNewsItem[];
  readonly ranAt: string;
}

export async function runNewsTracker(
  db: DatabaseSync,
  options: {
    organizationId: string;
    scope?: "all" | "national" | "international";
    query?: string;
    minRelevance?: number;
    maxItemsPerFeed?: number;
    enrichWithLlm?: boolean;
  },
): Promise<NewsTrackerResult> {
  const org = getOrganization(db, options.organizationId);
  if (!org) {
    throw new Error(`Organization not found: ${options.organizationId}`);
  }

  const scopeFilter = options.scope ?? "all";
  const minRelevance = options.minRelevance ?? 30;
  const maxItemsPerFeed = options.maxItemsPerFeed ?? 15;
  const topics = listTopics(db, options.organizationId);
  const profile = buildCompanyMatchProfile(org, topics, options.query);

  const registeredFeeds = ensureNewsTrackerSources(db, options.organizationId, options.query);
  const feedsToPoll = registeredFeeds.filter((f) => {
    if (scopeFilter === "all") return true;
    if (f.scope === "targeted") return true;
    return f.scope === scopeFilter;
  });

  const adapter = new RssAdapter({ timeoutMs: 8_000 });
  const llmCfg = loadLlmConfig();
  const useLlm = (options.enrichWithLlm ?? true) && llmCfg.mode === "openrouter" && Boolean(llmCfg.apiKey);

  // Fetch all selected RSS feeds concurrently with bounded timeout
  const fetchResults = await Promise.all(
    feedsToPoll.map(async (feed) => {
      const res = await adapter.fetch({
        id: feed.sourceId,
        organizationId: options.organizationId,
        name: feed.name,
        sourceType: "rss",
        url: feed.url,
        feedUrl: feed.url,
        language: feed.language,
      });
      return { feed, res };
    }),
  );

  let sourcesSucceeded = 0;
  const sourcesFailed: Array<{ name: string; scope: NewsScope; error: string }> = [];
  let articlesScanned = 0;
  let articlesRelevant = 0;
  let articlesIngested = 0;
  const trackedItems: TrackedNewsItem[] = [];
  const seenStoryIds = new Set<string>();

  for (const { feed, res } of fetchResults) {
    if (!res.ok) {
      const errMsg = res.error ?? "Feed fetch failed";
      if (res.httpStatus === 401 || res.httpStatus === 402 || res.httpStatus === 403) {
        db.prepare("DELETE FROM sources WHERE id = ?").run(feed.sourceId);
      } else {
        recordSourceFetchStatus(db, {
          sourceId: feed.sourceId,
          ok: false,
          httpStatus: res.httpStatus ?? null,
          errorMessage: errMsg,
        });
      }
      sourcesFailed.push({ name: feed.name, scope: feed.scope, error: errMsg });
      continue;
    }

    sourcesSucceeded++;
    const docs = res.documents.slice(0, maxItemsPerFeed);
    articlesScanned += docs.length;

    let feedNewCount = 0;

    for (const doc of docs) {
      const match = evaluateDocumentRelevance(doc, profile);
      if (!match.relevant) continue;
      articlesRelevant++;

      const persisted = persistRawDocument(db, doc, { isDemoData: false });
      if (persisted.status === "inserted" || persisted.status === "updated") {
        articlesIngested++;
        feedNewCount++;
      }

      const outcome = processArticleIntoIntelligence(db, options.organizationId, persisted.article);
      let detail = getStoryDetail(db, outcome.storyId);
      if (!detail) continue;

      let whyItMatters = detail.story.relevance_explanation;
      let recommendedAction = detail.story.recommended_action;
      let relevanceScore = Math.max(detail.story.relevance_score, match.scoreHint);

      // Run LLM semantic enrichment on newly ingested items when OpenRouter key is configured
      if (useLlm && (persisted.status === "inserted" || !whyItMatters || whyItMatters.includes("General ecosystem update"))) {
        const enriched = await generateArticleSemanticEnrichment(db, options.organizationId, persisted.article);
        if (enriched) {
          whyItMatters = enriched.whyItMatters;
          recommendedAction = enriched.recommendedAction;
          relevanceScore = Math.round((relevanceScore + enriched.relevanceScore) / 2);
          db.prepare(
            `UPDATE stories
             SET relevance_score = ?, relevance_explanation = ?, canonical_summary = ?,
                 recommended_action = ?, missing_evidence_json = ?
             WHERE id = ?`,
          ).run(
            relevanceScore,
            whyItMatters,
            enriched.summary,
            recommendedAction,
            JSON.stringify(enriched.missingEvidence),
            outcome.storyId,
          );
          detail = getStoryDetail(db, outcome.storyId) ?? detail;
        }
      }

      if (!whyItMatters || whyItMatters.includes("General ecosystem update")) {
        whyItMatters = buildDeterministicCompanyImpact(org, doc.title, match.matchedSignals, feed.name);
        db.prepare("UPDATE stories SET relevance_explanation = ?, relevance_score = ? WHERE id = ?").run(
          whyItMatters,
          Math.max(detail.story.relevance_score, relevanceScore),
          outcome.storyId,
        );
      }

      if (relevanceScore < minRelevance) continue;
      if (seenStoryIds.has(outcome.storyId)) continue;
      seenStoryIds.add(outcome.storyId);

      trackedItems.push({
        storyId: outcome.storyId,
        articleId: persisted.article.id,
        title: doc.title,
        sourceName: feed.name,
        scope: feed.scope,
        url: doc.originalUrl,
        publishedAt: doc.publishedAt,
        relevanceScore,
        evidenceLabel: detail.story.evidence_label,
        whyItMatters,
        recommendedAction,
        matchedSignals: match.matchedSignals,
      });
    }

    recordSourceFetchStatus(db, {
      sourceId: feed.sourceId,
      ok: true,
      httpStatus: res.httpStatus ?? 200,
      etag: res.etag ?? null,
      lastModified: res.lastModified ?? null,
      itemsFound: docs.length,
      itemsNew: feedNewCount,
    });
  }

  trackedItems.sort((a, b) => b.relevanceScore - a.relevanceScore);
  mergeDuplicateStoriesInDb(db, options.organizationId);

  const ranAt = nowIso();
  appendAuditLog(db, {
    actor: "news_tracker",
    event_type: "news_tracker_run",
    entity_type: "organization",
    entity_id: options.organizationId,
    details: {
      scope: scopeFilter,
      searchQuery: profile.searchQuery,
      sourcesPolled: feedsToPoll.length,
      sourcesSucceeded,
      sourcesFailedCount: sourcesFailed.length,
      articlesScanned,
      articlesRelevant,
      articlesIngested,
    },
  });

  return {
    ok: true,
    organizationId: options.organizationId,
    organizationName: org.name,
    searchQuery: profile.searchQuery,
    sourcesPolled: feedsToPoll.length,
    sourcesSucceeded,
    sourcesFailed,
    articlesScanned,
    articlesRelevant,
    articlesIngested,
    relevantNews: trackedItems,
    ranAt,
  };
}

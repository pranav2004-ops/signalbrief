import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Track live national (NDTV, ABP News, Economic Times, LiveMint, Google News India) and international (The Guardian, New York Times, BBC World, MS News/Bing News) news feeds, filter for relevance to the active company profile, explain why each relevant story matters and how it affects the company, and persist relevant stories into SignalBrief.",
  inputSchema: z.object({
    organizationId: z.string().min(1).default("org_voltpack_demo"),
    scope: z.enum(["all", "national", "international"]).default("all"),
    query: z
      .string()
      .optional()
      .describe("Optional custom topic/keyword query for Google News & MS News targeted watch"),
    minRelevance: z.number().min(0).max(100).default(30),
    maxItemsPerFeed: z.number().int().min(1).max(30).default(15),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    organizationId: z.string(),
    organizationName: z.string().optional(),
    searchQuery: z.string().optional(),
    sourcesPolled: z.number(),
    sourcesSucceeded: z.number(),
    sourcesFailed: z.array(
      z.object({
        name: z.string(),
        scope: z.string(),
        error: z.string(),
      }),
    ),
    articlesScanned: z.number(),
    articlesRelevant: z.number(),
    articlesIngested: z.number(),
    relevantNews: z.array(
      z.object({
        storyId: z.string(),
        articleId: z.string(),
        title: z.string(),
        sourceName: z.string(),
        scope: z.string(),
        url: z.string(),
        publishedAt: z.string().nullable(),
        relevanceScore: z.number(),
        evidenceLabel: z.string(),
        whyItMatters: z.string(),
        recommendedAction: z.string(),
        matchedSignals: z.array(z.string()),
      }),
    ),
    error: z.string().optional(),
  }),
  async execute({ organizationId, scope, query, minRelevance, maxItemsPerFeed }) {
    try {
      const { getDb } = await import("../../server/database/connection.js");
      const { runNewsTracker } = await import("../../server/news/tracker.js");
      const db = getDb();
      const result = await runNewsTracker(db, {
        organizationId,
        scope,
        query,
        minRelevance,
        maxItemsPerFeed,
      });
      return {
        ...result,
        sourcesFailed: result.sourcesFailed.map((f) => ({ ...f })),
        relevantNews: result.relevantNews.map((n) => ({
          ...n,
          matchedSignals: [...n.matchedSignals],
        })),
      };
    } catch (error) {
      return {
        ok: false,
        organizationId,
        sourcesPolled: 0,
        sourcesSucceeded: 0,
        sourcesFailed: [],
        articlesScanned: 0,
        articlesRelevant: 0,
        articlesIngested: 0,
        relevantNews: [],
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});

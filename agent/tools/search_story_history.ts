import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Search SignalBrief's stored stories, claims, corrections, and regulatory items by keyword or category.",
  inputSchema: z.object({
    query: z.string().default(""),
    category: z.string().optional().describe("Optional filter: safety, regulation, procurement, market"),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
    limit: z.number().int().min(1).max(20).default(8),
  }),
    outputSchema: z.object({
    matches: z.array(
      z.object({
        storyId: z.string(),
        title: z.string(),
        category: z.string(),
        status: z.string(),
        evidenceLabel: z.string(),
        evidenceExplanation: z.string(),
        relevanceScore: z.number(),
        relevanceExplanation: z.string(),
        recommendedAction: z.string(),
        safetyWatch: z.boolean(),
        sourceCount: z.number(),
        independentSourceCount: z.number(),
        activeClaims: z.array(z.string()),
        supersededClaims: z.array(z.string()),
        translatedSummaries: z.array(z.string()),
        quotedExcerpts: z.array(z.string()),
      }),
    ),
    unmonitoredNotice: z.string().optional(),
  }),
  async execute({ query, category, organizationId, limit }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { getStoryDetail, listStories } = await import("../../server/database/repositories.js");

    const db = getDb();
    const q = query.trim().toLowerCase();
    const stories = listStories(db, organizationId);
    const queryStop = new Set([
      "the", "and", "for", "with", "does", "what", "when", "where", "which", "who", "how",
      "are", "was", "were", "did", "can", "will", "should", "this", "that", "from", "into",
      "about", "right", "now", "second", "article", "confirm", "actually", "happening", "pricing",
      "price", "increase", "changed", "day",
    ]);
    const rawTokens = q.replace(/[^\p{L}\p{N}\s%-]/gu, " ").split(/\s+/).filter((t) => t.length >= 2);
    const focusTokens = rawTokens.filter((t) => !queryStop.has(t));
    const tokens = focusTokens.length > 0 ? focusTokens : rawTokens;

    type MatchRow = {
      storyId: string;
      title: string;
      category: string;
      status: string;
      evidenceLabel: string;
      evidenceExplanation: string;
      relevanceScore: number;
      relevanceExplanation: string;
      recommendedAction: string;
      safetyWatch: boolean;
      sourceCount: number;
      independentSourceCount: number;
      activeClaims: string[];
      supersededClaims: string[];
      translatedSummaries: string[];
      quotedExcerpts: string[];
    };

    const scoredResults: Array<{ matchScore: number; row: MatchRow }> = [];
    for (const s of stories) {
      if (category && s.category !== category) continue;
      const detail = getStoryDetail(db, s.id);
      if (!detail) continue;

      const searchable = [
        s.title,
        s.canonical_summary,
        s.category,
        s.relevance_explanation,
        s.evidence_explanation,
        ...detail.claims.map((c) => c.claim_text),
        ...detail.articles.map((a) => `${a.title} ${a.body_text} ${a.translated_summary ?? ""}`),
      ]
        .join("\n")
        .toLowerCase();

      const hits = tokens.filter((tok) => searchable.includes(tok));
      const matchesQuery = tokens.length === 0 || hits.length > 0;
      if (!matchesQuery) continue;

      const titleLower = s.title.toLowerCase();
      const titleBonus = tokens.filter((tok) => titleLower.includes(tok)).length * 3;
      scoredResults.push({
        matchScore: hits.length + titleBonus,
        row: {
          storyId: s.id,
          title: s.title,
          category: s.category,
          status: s.status,
          evidenceLabel: s.evidence_label,
          evidenceExplanation: s.evidence_explanation,
          relevanceScore: s.relevance_score,
          relevanceExplanation: s.relevance_explanation,
          recommendedAction: s.recommended_action,
          safetyWatch: s.safety_watch === 1,
          sourceCount: detail.articles.length,
          independentSourceCount: detail.independenceGroupCount,
          activeClaims: detail.claims
            .filter((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted")
            .map((c) => `[${c.claim_status}] ${c.claim_text}`),
          supersededClaims: detail.claims
            .filter((c) => c.claim_status === "superseded" || c.claim_status === "retracted")
            .map((c) => `[${c.claim_status}] ${c.claim_text}`),
          translatedSummaries: detail.articles
            .map((a) => a.translated_summary)
            .filter((x): x is string => Boolean(x)),
          quotedExcerpts: detail.evidence.slice(0, 3).map((e) => e.quoted_text),
        },
      });
    }

    scoredResults.sort((a, b) => b.matchScore - a.matchScore || b.row.relevanceScore - a.row.relevanceScore);
    const results = scoredResults.slice(0, limit).map((x) => x.row);

    return {
      matches: results,
      unmonitoredNotice:
        results.length === 0
          ? `No stored SignalBrief stories matched "${query}". Check Source Monitor to verify whether that topic or source is monitored.`
          : undefined,
    };
  },
});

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

    const results = [];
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

      const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
      const matchesQuery = tokens.length === 0 || tokens.some((tok) => searchable.includes(tok));
      if (!matchesQuery) continue;

      results.push({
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
      });

      if (results.length >= limit) break;
    }

    return {
      matches: results,
      unmonitoredNotice:
        results.length === 0
          ? `No stored SignalBrief stories matched "${query}". Check Source Monitor to verify whether that topic or source is monitored.`
          : undefined,
    };
  },
});

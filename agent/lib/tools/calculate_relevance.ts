import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Calculate explainable 100-point business relevance score and structured decision breakdown for a story against an organization profile.",
  inputSchema: z.object({
    storyId: z.string().min(1),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    storyId: z.string(),
    totalScore: z.number().optional(),
    breakdown: z.record(z.string(), z.number()).optional(),
    explanation: z.string().optional(),
    recommendedAction: z.string().optional(),
    safetyWatch: z.boolean().optional(),
    error: z.string().optional(),
  }),
  async execute({ storyId, organizationId }) {
    const { getDb } = await import("../../../server/database/connection.js");
    const { getOrganization, getStoryDetail } = await import("../../../server/database/repositories.js");
    const { calculateBusinessRelevance } = await import("../../../server/ranking/scorer.js");

    const db = getDb();
    const org = getOrganization(db, organizationId);
    const detail = getStoryDetail(db, storyId);
    if (!org || !detail) return { ok: false, storyId, error: "Organization or story not found" };

    const res = calculateBusinessRelevance({
      org,
      storyText: `${detail.story.title}\n${detail.story.canonical_summary}\n${detail.articles.map((a) => a.body_text).join("\n")}`,
      category: detail.story.category,
      claims: detail.claims,
      evidenceLabel: detail.story.evidence_label,
    });

    return {
      ok: true,
      storyId,
      totalScore: res.totalScore,
      breakdown: res.breakdown,
      explanation: res.explanation,
      recommendedAction: res.recommendedAction,
      safetyWatch: res.safetyWatch,
    };
  },
});

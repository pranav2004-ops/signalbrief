import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Evaluate evidence strength, independent source lineages, headline/body mismatches, and numerical conflicts for a story.",
  inputSchema: z.object({
    storyId: z.string().min(1),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    storyId: z.string(),
    evidenceLabel: z.string().optional(),
    explanation: z.string().optional(),
    totalSourceCount: z.number().optional(),
    independentSourceCount: z.number().optional(),
    missingEvidence: z.array(z.string()).optional(),
    numericalConflicts: z.array(z.object({ subject: z.string(), summary: z.string() })).optional(),
    error: z.string().optional(),
  }),
  async execute({ storyId }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { getStoryDetail } = await import("../../server/database/repositories.js");
    const { detectHeadlineBodyMismatch } = await import("../../server/claims/extractor.js");
    const { assessStoryEvidence } = await import("../../server/verification/verifier.js");

    const db = getDb();
    const detail = getStoryDetail(db, storyId);
    if (!detail) return { ok: false, storyId, error: `Story not found: ${storyId}` };

    const mismatches = detail.articles
      .map((a) => detectHeadlineBodyMismatch(a.title, a.body_text))
      .filter((m) => m.mismatch && m.reason)
      .map((m) => m.reason!);

    const assessed = assessStoryEvidence({
      claims: detail.claims,
      evidence: detail.evidence,
      headlineMismatches: mismatches,
      extractionQualities: detail.articles.map((a) => a.extraction_quality),
    });

    return {
      ok: true,
      storyId,
      evidenceLabel: assessed.label,
      explanation: assessed.explanation,
      totalSourceCount: assessed.totalSourceCount,
      independentSourceCount: assessed.independentSourceCount,
      missingEvidence: assessed.missingEvidence,
      numericalConflicts: assessed.numericalConflicts.map((c) => ({ subject: c.subject, summary: c.summary })),
    };
  },
});

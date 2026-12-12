import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Apply a transactional correction or retraction to an existing story, superseding prior claims while preserving history and briefing versions.",
  inputSchema: z.object({
    storyId: z.string().min(1),
    correctingArticleId: z.string().min(1),
    correctionType: z
      .enum(["numerical_revision", "applicability_restriction", "retraction", "inaccessible_source", "conflicting_primary"])
      .optional(),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    applied: z.boolean(),
    duplicateSkipped: z.boolean(),
    correctionId: z.string().optional(),
    changeSummary: z.string(),
    error: z.string().optional(),
  }),
  async execute({ storyId, correctingArticleId, correctionType }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { getArticle } = await import("../../server/database/repositories.js");
    const { applyCorrectionTransaction } = await import("../../server/corrections/engine.js");

    const db = getDb();
    const article = getArticle(db, correctingArticleId);
    if (!article) {
      return { ok: false, applied: false, duplicateSkipped: false, changeSummary: "", error: `Article not found: ${correctingArticleId}` };
    }

    const res = applyCorrectionTransaction(db, {
      storyId,
      correctingArticle: article,
      correctionType,
    });

    return {
      ok: true,
      applied: res.applied,
      duplicateSkipped: res.duplicateSkipped,
      correctionId: res.correctionId,
      changeSummary: res.changeSummary,
    };
  },
});

import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Extract structured atomic claims, headline-vs-body mismatches, and upstream lineage hints from a stored article.",
  inputSchema: z.object({
    articleId: z.string().min(1),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    articleId: z.string(),
    claims: z.array(
      z.object({
        claimText: z.string(),
        claimStatus: z.string(),
        subject: z.string(),
        predicate: z.string(),
        quotedText: z.string(),
        sourceIndependenceGroup: z.string(),
        headlineOverstatesBody: z.boolean(),
        headlineMismatchReason: z.string().nullable(),
      }),
    ),
    error: z.string().optional(),
  }),
  async execute({ articleId }) {
    const { getDb } = await import("../../../server/database/connection.js");
    const { getArticle, getSource } = await import("../../../server/database/repositories.js");
    const { extractClaimsFromArticle } = await import("../../../server/claims/extractor.js");

    const db = getDb();
    const article = getArticle(db, articleId);
    if (!article) return { ok: false, articleId, claims: [], error: `Article not found: ${articleId}` };
    const source = getSource(db, article.source_id);
    const extracted = extractClaimsFromArticle(article, { authorityTier: source?.authority_tier });

    return {
      ok: true,
      articleId,
      claims: extracted.map((c) => ({
        claimText: c.claimText,
        claimStatus: c.claimStatus,
        subject: c.subject,
        predicate: c.predicate,
        quotedText: c.quotedText,
        sourceIndependenceGroup: c.sourceIndependenceGroup,
        headlineOverstatesBody: c.headlineOverstatesBody,
        headlineMismatchReason: c.headlineMismatchReason,
      })),
    };
  },
});

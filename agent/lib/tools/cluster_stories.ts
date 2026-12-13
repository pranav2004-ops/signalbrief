import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Match an unclustered article into an existing evolving story cluster or create a new story cluster.",
  inputSchema: z.object({
    articleId: z.string().min(1),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    storyId: z.string().optional(),
    action: z.string().optional(),
    error: z.string().optional(),
  }),
  async execute({ articleId, organizationId }) {
    const { getDb } = await import("../../../server/database/connection.js");
    const { getArticle } = await import("../../../server/database/repositories.js");
    const { processArticleIntoIntelligence } = await import("../../../server/pipeline/orchestrator.js");

    const db = getDb();
    const article = getArticle(db, articleId);
    if (!article) return { ok: false, error: `Article not found: ${articleId}` };
    const result = processArticleIntoIntelligence(db, organizationId, article);
    return { ok: true, storyId: result.storyId, action: result.action };
  },
});

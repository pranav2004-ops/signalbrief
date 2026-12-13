import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Run idempotent ingestion for a configured source ID in SignalBrief and cluster any new articles into stories.",
  inputSchema: z.object({
    sourceId: z.string().min(1).describe("Configured source ID, e.g. src_trade_newsletter"),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    sourceId: z.string(),
    notModified: z.boolean().optional(),
    insertedCount: z.number(),
    updatedCount: z.number(),
    duplicateCount: z.number(),
    storyIds: z.array(z.string()),
    error: z.string().optional(),
  }),
  async execute({ sourceId, organizationId }) {
    const { getDb } = await import("../../../server/database/connection.js");
    const { getArticle } = await import("../../../server/database/repositories.js");
    const { runSourceIngestion } = await import("../../../server/ingestion/service.js");
    const { processArticleIntoIntelligence } = await import("../../../server/pipeline/orchestrator.js");

    const db = getDb();
    const res = await runSourceIngestion(db, sourceId);
    const storyIds: string[] = [];
    for (const artId of res.articleIds) {
      const art = getArticle(db, artId);
      if (art) {
        const clustered = processArticleIntoIntelligence(db, organizationId, art);
        storyIds.push(clustered.storyId);
      }
    }
    return {
      ok: res.ok,
      sourceId,
      notModified: res.notModified,
      insertedCount: res.insertedCount,
      updatedCount: res.updatedCount,
      duplicateCount: res.duplicateCount,
      storyIds: Array.from(new Set(storyIds)),
      error: res.error,
    };
  },
});

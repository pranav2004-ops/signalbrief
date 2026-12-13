import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Fetch and parse an RSS or Atom feed URL safely (respecting ETag/Last-Modified, SSRF protection, and deduplication).",
  inputSchema: z.object({
    feedUrl: z.string().url().describe("Public RSS or Atom XML feed URL"),
    sourceId: z.string().min(1).default("src_trade_newsletter"),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    notModified: z.boolean(),
    itemsFound: z.number(),
    insertedCount: z.number(),
    duplicateCount: z.number(),
    error: z.string().optional(),
  }),
  async execute({ feedUrl, sourceId, organizationId }) {
    const { getDb } = await import("../../../server/database/connection.js");
    const { RssAdapter } = await import("../../../server/ingestion/adapters/rss-adapter.js");
    const { persistRawDocument } = await import("../../../server/ingestion/service.js");
    const { processArticleIntoIntelligence } = await import("../../../server/pipeline/orchestrator.js");

    const db = getDb();
    const adapter = new RssAdapter();
    const res = await adapter.fetch({
      id: sourceId,
      organizationId,
      name: "RSS Feed Fetch",
      sourceType: "rss",
      url: feedUrl,
      feedUrl,
    });

    if (!res.ok) {
      return {
        ok: false,
        notModified: false,
        itemsFound: 0,
        insertedCount: 0,
        duplicateCount: 0,
        error: res.error,
      };
    }

    let insertedCount = 0;
    let duplicateCount = 0;
    for (const doc of res.documents) {
      const p = persistRawDocument(db, doc);
      if (p.status === "inserted" || p.status === "updated") insertedCount++;
      else duplicateCount++;
      processArticleIntoIntelligence(db, organizationId, p.article);
    }

    return {
      ok: true,
      notModified: res.notModified,
      itemsFound: res.documents.length,
      insertedCount,
      duplicateCount,
    };
  },
});

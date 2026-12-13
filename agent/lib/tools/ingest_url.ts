import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Fetch and ingest a public webpage URL safely (with SSRF protection and Readability extraction) into SignalBrief.",
  inputSchema: z.object({
    url: z.string().url().describe("Public http/https URL to fetch and ingest"),
    sourceId: z.string().min(1).default("src_industry_portal"),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    status: z.string(),
    articleId: z.string().optional(),
    storyId: z.string().optional(),
    title: z.string().optional(),
    extractionStatus: z.string().optional(),
    isPaywalled: z.boolean().optional(),
    error: z.string().optional(),
  }),
  async execute({ url, sourceId, organizationId }) {
    const { getDb } = await import("../../../server/database/connection.js");
    const { HtmlAdapter } = await import("../../../server/ingestion/adapters/html-adapter.js");
    const { persistRawDocument } = await import("../../../server/ingestion/service.js");
    const { processArticleIntoIntelligence } = await import("../../../server/pipeline/orchestrator.js");

    const db = getDb();
    const adapter = new HtmlAdapter();
    const fetched = await adapter.fetch({
      id: sourceId,
      organizationId,
      name: "Manual URL Ingestion",
      sourceType: "html",
      url,
    });

    if (!fetched.ok || fetched.documents.length === 0) {
      return { ok: false, status: "failed", error: fetched.error ?? "No content extracted from URL" };
    }

    const doc = fetched.documents[0]!;
    const persisted = persistRawDocument(db, doc);
    const clustered = processArticleIntoIntelligence(db, organizationId, persisted.article);

    return {
      ok: true,
      status: persisted.status,
      articleId: persisted.article.id,
      storyId: clustered.storyId,
      title: persisted.article.title,
      extractionStatus: persisted.article.extraction_status,
      isPaywalled: persisted.article.is_paywalled === 1,
    };
  },
});

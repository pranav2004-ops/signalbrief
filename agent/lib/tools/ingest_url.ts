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
    author: z.string().nullable().optional(),
    publishedAt: z.string().nullable().optional(),
    content: z.string().optional(),
    extractionStatus: z.string().optional(),
    isPaywalled: z.boolean().optional(),
    error: z.string().optional(),
  }),
  async execute({ url, sourceId, organizationId }) {
    try {
      const { getDb } = await import("../../../server/database/connection.js");
      const { getOrganization, getSource, nowIso } = await import("../../../server/database/repositories.js");
      const { HtmlAdapter } = await import("../../../server/ingestion/adapters/html-adapter.js");
      const { persistRawDocument } = await import("../../../server/ingestion/service.js");
      const { processArticleIntoIntelligence } = await import("../../../server/pipeline/orchestrator.js");

      const db = getDb();

      // Resolve a valid sourceId that satisfies the articles.source_id foreign key.
      let resolvedSourceId = sourceId;
      if (!getSource(db, resolvedSourceId)) {
        const org = getOrganization(db, organizationId);
        if (!org) {
          return {
            ok: false,
            status: "failed",
            error: `Organization "${organizationId}" not found. Load the demo workspace or create an organization first.`,
          };
        }
        const existingSource = db
          .prepare("SELECT id FROM sources WHERE organization_id = ? LIMIT 1")
          .get(organizationId) as unknown as { id: string } | undefined;
        if (existingSource) {
          resolvedSourceId = existingSource.id;
        } else {
          const ts = nowIso();
          resolvedSourceId = `src_manual_url_${organizationId}`;
          db.prepare(
            `INSERT INTO sources (
              id, organization_id, name, source_type, url, authority_tier, reliability_weight,
              poll_interval_minutes, enabled, health_status, created_at, updated_at
            ) VALUES (?, ?, ?, 'html', ?, 'trade_media', 0.6, 60, 1, 'healthy', ?, ?)`,
          ).run(resolvedSourceId, organizationId, "Manual URL Ingestion", url, ts, ts);
        }
      }

      const adapter = new HtmlAdapter();
      const fetched = await adapter.fetch({
        id: resolvedSourceId,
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

      if (persisted.article.is_paywalled === 1 || persisted.article.extraction_status === "empty") {
        return {
          ok: false,
          status: persisted.article.extraction_status,
          articleId: persisted.article.id,
          title: persisted.article.title,
          extractionStatus: persisted.article.extraction_status,
          isPaywalled: persisted.article.is_paywalled === 1,
          error:
            persisted.article.is_paywalled === 1
              ? "The target URL is paywalled or restricted access (HTTP 401/402/403 or subscriber gate)."
              : "The target URL returned no extractable article text (it may require JavaScript rendering).",
        };
      }

      const clustered = processArticleIntoIntelligence(db, organizationId, persisted.article);
      const maxChars = 8_000;
      const body = persisted.article.body_text;
      const content = body.length > maxChars ? `${body.slice(0, maxChars)}\n\n[Truncated]` : body;

      return {
        ok: true,
        status: persisted.status,
        articleId: persisted.article.id,
        storyId: clustered.storyId,
        title: persisted.article.title,
        author: persisted.article.author,
        publishedAt: persisted.article.published_at,
        content,
        extractionStatus: persisted.article.extraction_status,
        isPaywalled: persisted.article.is_paywalled === 1,
      };
    } catch (error) {
      return {
        ok: false,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});

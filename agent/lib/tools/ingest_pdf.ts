import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Ingest a PDF document by public URL or local workspace path, extracting page-level text, sections, and regulatory metadata.",
  inputSchema: z.object({
    urlOrPath: z.string().min(1).describe("Public PDF URL or relative workspace data path"),
    sourceId: z.string().min(1).default("src_gov_safety_pdf"),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
    titleOverride: z.string().optional(),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    articleId: z.string().optional(),
    storyId: z.string().optional(),
    totalPages: z.number().optional(),
    extractionStatus: z.string().optional(),
    extractionQuality: z.string().optional(),
    error: z.string().optional(),
  }),
  async execute({ urlOrPath, sourceId, organizationId, titleOverride }) {
    const { readFileSync } = await import("node:fs");
    const { resolve, sep } = await import("node:path");
    const { getDb } = await import("../../../server/database/connection.js");
    const { PdfAdapter, extractPdfFromBuffer } = await import("../../../server/ingestion/adapters/pdf-adapter.js");
    const { persistRawDocument } = await import("../../../server/ingestion/service.js");
    const { processArticleIntoIntelligence } = await import("../../../server/pipeline/orchestrator.js");

    const db = getDb();
    try {
      let doc;
      if (urlOrPath.startsWith("http://") || urlOrPath.startsWith("https://")) {
        const adapter = new PdfAdapter();
        const res = await adapter.fetch({
          id: sourceId,
          organizationId,
          name: "PDF Ingestion",
          sourceType: "pdf",
          url: urlOrPath,
        });
        if (!res.ok || res.documents.length === 0) {
          return { ok: false, error: res.error ?? "Failed to fetch PDF URL" };
        }
        doc = res.documents[0]!;
      } else {
        const workspaceDataDir = resolve(process.cwd(), "data");
        const resolved = resolve(process.cwd(), urlOrPath);
        if (!resolved.startsWith(workspaceDataDir + sep)) {
          return { ok: false, error: "Local PDF path must reside inside workspace data/ directory." };
        }
        const bytes = new Uint8Array(readFileSync(resolved));
        doc = await extractPdfFromBuffer({
          bytes,
          filename: resolved.split(/[\\/]/).pop() || "document.pdf",
          sourceId,
          originalUrl: `https://demo.signalbrief.local/docs/${resolved.split(/[\\/]/).pop()}`,
          titleOverride,
          mimeType: "application/pdf",
        });
      }

      const persisted = persistRawDocument(db, doc);
      const clustered = processArticleIntoIntelligence(db, organizationId, persisted.article);
      return {
        ok: true,
        articleId: persisted.article.id,
        storyId: clustered.storyId,
        totalPages: doc.pages?.length ?? 0,
        extractionStatus: persisted.article.extraction_status,
        extractionQuality: persisted.article.extraction_quality,
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
});

import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Unified ingestion tool for SignalBrief: handles configured sourceId, public URL (HTML, RSS, Google Alerts RSS, t.me/s/, PDF), pasted text/newsletter/Slack export, OR diagnoses forwarded 'You missed this' news.",
  inputSchema: z.object({
    sourceId: z.string().optional().describe("Configured source ID (e.g. src_live_cleantechnica)."),
    url: z.string().optional().describe("Public http/https URL (HTML, RSS, Google Alerts RSS, t.me/s/, or PDF)."),
    title: z.string().optional(),
    bodyText: z.string().optional().describe("Optional pasted article, forwarded email, Slack JSON export, or 'You missed this' item."),
    checkMissedCoverage: z
      .boolean()
      .default(false)
      .describe("When true, checks whether SignalBrief already saw, filtered, or missed this forwarded item and fixes monitoring."),
    sourceType: z.enum(["auto", "html", "rss", "pdf", "telegram_public"]).default("auto"),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    mode: z.string(),
    insertedCount: z.number(),
    duplicateCount: z.number(),
    storyIds: z.array(z.string()),
    verdict: z.string().optional(),
    explanation: z.string().optional(),
    fixApplied: z.string().optional(),
    addedSourceId: z.string().nullable().optional(),
    error: z.string().optional(),
  }),
  async execute({ sourceId, url, title, bodyText, checkMissedCoverage, sourceType, organizationId }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { getArticle } = await import("../../server/database/repositories.js");
    const { HtmlAdapter } = await import("../../server/ingestion/adapters/html-adapter.js");
    const { parseForwardedNewsletterOrSlackExport } = await import("../../server/ingestion/adapters/manual-adapter.js");
    const { PdfAdapter } = await import("../../server/ingestion/adapters/pdf-adapter.js");
    const { RssAdapter } = await import("../../server/ingestion/adapters/rss-adapter.js");
    const { TelegramPublicAdapter } = await import("../../server/ingestion/adapters/telegram-public-adapter.js");
    const { persistRawDocument, runSourceIngestion } = await import("../../server/ingestion/service.js");
    const { investigateForwardedNews } = await import("../../server/pipeline/missed-coverage.js");
    const { processArticleIntoIntelligenceAsync } = await import("../../server/pipeline/orchestrator.js");

    const db = getDb();
    if (checkMissedCoverage && (url || bodyText || title)) {
      const diag = await investigateForwardedNews(db, {
        organizationId,
        forwardedTextOrUrl: url?.trim() || bodyText?.trim() || title?.trim() || "",
        title,
      });
      return {
        ok: true,
        mode: "missed_coverage_diagnosis",
        insertedCount: diag.verdict === "never_covered_source" ? 1 : 0,
        duplicateCount: diag.verdict === "already_seen" ? 1 : 0,
        storyIds: diag.storyId ? [diag.storyId] : [],
        verdict: diag.verdict,
        explanation: diag.explanation,
        fixApplied: diag.fixApplied,
        addedSourceId: diag.addedSourceId,
      };
    }
    if (sourceId) {
      const res = await runSourceIngestion(db, sourceId);
      const storyIds: string[] = [];
      for (const artId of res.articleIds) {
        const art = getArticle(db, artId);
        if (art) {
          const outcome = await processArticleIntoIntelligenceAsync(db, organizationId, art, { useLlm: true });
          storyIds.push(outcome.storyId);
        }
      }
      return {
        ok: res.ok,
        mode: "source_id",
        insertedCount: res.insertedCount,
        duplicateCount: res.duplicateCount,
        storyIds: Array.from(new Set(storyIds)),
        error: res.error,
      };
    }

    if (url) {
      const cleanUrl = url.trim();
      const detectedType =
        sourceType !== "auto"
          ? sourceType
          : /(?:^|\.)t\.me\//i.test(cleanUrl)
            ? "telegram_public"
            : cleanUrl.toLowerCase().endsWith(".pdf")
              ? "pdf"
              : /feed|rss|\.xml|news\.google\.com\/rss/i.test(cleanUrl)
                ? "rss"
                : "html";
      const adapter =
        detectedType === "rss"
          ? new RssAdapter()
          : detectedType === "pdf"
            ? new PdfAdapter()
            : detectedType === "telegram_public"
              ? new TelegramPublicAdapter()
              : new HtmlAdapter();
      const fetchRes = await adapter.fetch({
        id: "src_industry_portal",
        organizationId,
        name: "On-demand URL ingest",
        sourceType: detectedType,
        url: cleanUrl,
        feedUrl: detectedType === "rss" ? cleanUrl : null,
      });
      if (!fetchRes.ok) {
        return {
          ok: false,
          mode: detectedType,
          insertedCount: 0,
          duplicateCount: 0,
          storyIds: [],
          error: fetchRes.error ?? "Failed to fetch URL",
        };
      }
      let insertedCount = 0;
      let duplicateCount = 0;
      const storyIds: string[] = [];
      for (const rawDoc of fetchRes.documents.slice(0, 12)) {
        const persisted = persistRawDocument(db, rawDoc, { isDemoData: false });
        if (persisted.status === "inserted") insertedCount++;
        else if (persisted.status === "duplicate_skipped") duplicateCount++;
        const outcome = await processArticleIntoIntelligenceAsync(db, organizationId, persisted.article, { useLlm: true });
        storyIds.push(outcome.storyId);
      }
      return {
        ok: true,
        mode: detectedType,
        insertedCount,
        duplicateCount,
        storyIds: Array.from(new Set(storyIds)),
      };
    }

    if (bodyText && bodyText.trim().length > 0) {
      const docs = parseForwardedNewsletterOrSlackExport({
        rawPayload: bodyText,
        sourceId: "src_industry_portal",
        fallbackTitle: title,
      });
      let insertedCount = 0;
      let duplicateCount = 0;
      const storyIds: string[] = [];
      for (const doc of docs.slice(0, 10)) {
        const persisted = persistRawDocument(db, doc, { isDemoData: false });
        if (persisted.status === "inserted") insertedCount++;
        else if (persisted.status === "duplicate_skipped") duplicateCount++;
        const outcome = await processArticleIntoIntelligenceAsync(db, organizationId, persisted.article, { useLlm: false });
        storyIds.push(outcome.storyId);
      }
      return {
        ok: true,
        mode: "manual_text_or_export",
        insertedCount,
        duplicateCount,
        storyIds: Array.from(new Set(storyIds)),
      };
    }

    return {
      ok: false,
      mode: "none",
      insertedCount: 0,
      duplicateCount: 0,
      storyIds: [],
      error: "Provide one of sourceId, url, or bodyText.",
    };
  },
});

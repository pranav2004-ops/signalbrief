import { defineTool } from "eve/tools";
import { z } from "zod";

const MAX_CONTENT_CHARS = 12_000;

export default defineTool({
  description:
    "Fetch a public webpage or news article URL safely (with SSRF protection and Readability extraction) and return its extracted title, metadata, and text content.",
  inputSchema: z.object({
    url: z.string().url().describe("Public http/https URL to fetch"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    url: z.string(),
    finalUrl: z.string().optional(),
    title: z.string().optional(),
    author: z.string().nullable().optional(),
    publishedAt: z.string().nullable().optional(),
    extractionStatus: z.string().optional(),
    isPaywalled: z.boolean().optional(),
    content: z.string().optional(),
    error: z.string().optional(),
  }),
  async execute({ url }) {
    try {
      const { HtmlAdapter } = await import("../../server/ingestion/adapters/html-adapter.js");
      const adapter = new HtmlAdapter();
      const fetched = await adapter.fetch({
        id: "web_fetch",
        organizationId: "org_voltpack_demo",
        name: "Web Fetch",
        sourceType: "html",
        url,
      });

      if (!fetched.ok || fetched.documents.length === 0) {
        return {
          ok: false,
          url,
          error: fetched.error ?? "No content extracted from URL",
        };
      }

      const doc = fetched.documents[0]!;
      const isPaywalled = doc.isPaywalled;
      if (isPaywalled || doc.extractionStatus === "empty") {
        return {
          ok: false,
          url,
          finalUrl: doc.canonicalUrl,
          title: doc.title,
          extractionStatus: doc.extractionStatus,
          isPaywalled,
          error: isPaywalled
            ? `Access restricted or paywalled (HTTP ${fetched.httpStatus ?? 403}).`
            : "No readable article text could be extracted from this page (it may require JavaScript rendering).",
        };
      }

      const content =
        doc.bodyText.length > MAX_CONTENT_CHARS
          ? `${doc.bodyText.slice(0, MAX_CONTENT_CHARS)}\n\n[Truncated]`
          : doc.bodyText;

      return {
        ok: true,
        url,
        finalUrl: doc.canonicalUrl,
        title: doc.title,
        author: doc.author,
        publishedAt: doc.publishedAt,
        extractionStatus: doc.extractionStatus,
        isPaywalled: false,
        content,
      };
    } catch (error) {
      return {
        ok: false,
        url,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});

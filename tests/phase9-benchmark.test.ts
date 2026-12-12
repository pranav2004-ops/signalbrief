import { describe, expect, it } from "vitest";
import { runReproducibleBenchmark } from "../evals/benchmark-baseline.js";
import { HtmlAdapter } from "../server/ingestion/adapters/html-adapter.js";
import { validatePdfUpload } from "../server/ingestion/adapters/pdf-adapter.js";
import { RssAdapter } from "../server/ingestion/adapters/rss-adapter.js";
import { loadLlmConfig } from "../server/llm/config.js";
import { classifyProviderError, resolveSignalBriefModel } from "../server/llm/provider.js";

describe("Phase 9: Reproducible Baseline Benchmark & Reliability Gates", () => {
  it("outperforms the generic summarization baseline across all 10 fixed-dataset checks", async () => {
    const report = await runReproducibleBenchmark();
    expect(report.cases).toHaveLength(10);
    expect(report.signalBriefScore.passed).toBe(10);
    expect(report.signalBriefScore.ratePct).toBe(100);
    expect(report.baselineScore.passed).toBeLessThan(report.signalBriefScore.passed);
    expect(report.byDimension.duplicate_handling.signalBriefPassed).toBe(2);
    expect(report.byDimension.correction_handling.signalBriefPassed).toBe(1);
    expect(report.byDimension.evidence_quality.signalBriefPassed).toBe(3);
    expect(report.byDimension.business_relevance.signalBriefPassed).toBe(2);
    expect(report.byDimension.regulatory_extraction.signalBriefPassed).toBe(2);
  }, 15_000);

  it("enforces reliability guards for missing key, rate limits, invalid URLs, failed feeds, corrupted PDFs, and empty pages", async () => {
    // 1. Missing API key switches to deterministic mock mode
    const cfg = loadLlmConfig({ NODE_ENV: "test" });
    expect(cfg.mode).toBe("mock");
    const resolved = resolveSignalBriefModel("default", cfg);
    expect(resolved.mode).toBe("mock");

    // 2. Rate limits are classified retryable + fallback-eligible
    const rateErr = classifyProviderError({ status: 429, message: "Too Many Requests" });
    expect(rateErr.kind).toBe("rate_limit");
    expect(rateErr.retryable).toBe(true);
    expect(rateErr.shouldFallback).toBe(true);

    // 3. Invalid/non-HTTP URLs rejected cleanly by RSS adapter
    const rss = new RssAdapter();
    const invalidRes = await rss.fetch({
      id: "src_invalid",
      organizationId: "org_demo",
      name: "Invalid URL",
      sourceType: "rss",
      url: "ftp://127.0.0.1/feed.xml",
      feedUrl: "ftp://127.0.0.1/feed.xml",
    });
    expect(invalidRes.ok).toBe(false);
    expect(invalidRes.error).toBeTruthy();

    // 4. Failed RSS HTTP 500 feed reports error instead of silent success
    const failingRss = new RssAdapter({
      dnsLookup: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async () => new Response("Internal Error", { status: 500 }),
    });
    const failedFeed = await failingRss.fetch({
      id: "src_fail_500",
      organizationId: "org_demo",
      name: "Failing Feed",
      sourceType: "rss",
      url: "https://example.com/feed.xml",
      feedUrl: "https://example.com/feed.xml",
    });
    expect(failedFeed.ok).toBe(false);
    expect(failedFeed.error).toContain("500");

    // 5. Corrupted PDF header rejected before Python extraction
    const badPdf = validatePdfUpload({
      filename: "corrupt.pdf",
      mimeType: "application/pdf",
      bytes: new TextEncoder().encode("NOT_A_PDF_FILE_HEADER"),
    });
    expect(badPdf.ok).toBe(false);

    // 6. Empty HTML extraction flagged honestly (never fabricated)
    const emptyHtmlAdapter = new HtmlAdapter({
      dnsLookup: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async () => new Response("<html><head><title>Empty</title></head><body></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    });
    const emptyRes = await emptyHtmlAdapter.fetch({
      id: "src_empty_html",
      organizationId: "org_demo",
      name: "Empty Page",
      sourceType: "html",
      url: "https://example.com/empty",
    });
    expect(emptyRes.ok).toBe(true);
    expect(emptyRes.documents[0]?.extractionStatus).toBe("empty");
    expect(emptyRes.documents[0]?.extractionQuality).toBe("low");
  }, 15_000);
});

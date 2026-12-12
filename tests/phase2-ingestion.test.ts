import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../server/database/connection.js";
import { listAuditLogs, upsertSource } from "../server/database/repositories.js";
import { DEMO_ORG_ID } from "../server/demo/sources.js";
import { seedProfilesAndSources } from "../server/demo/seed.js";
import { HtmlAdapter, extractHtmlArticle } from "../server/ingestion/adapters/html-adapter.js";
import { buildManualDocument } from "../server/ingestion/adapters/manual-adapter.js";
import { extractPdfFromBuffer, validatePdfUpload } from "../server/ingestion/adapters/pdf-adapter.js";
import { RssAdapter, parseFeedXml } from "../server/ingestion/adapters/rss-adapter.js";
import { SsrfBlockedError, safeFetch, validateOutboundUrl } from "../server/ingestion/security.js";
import { persistRawDocument, runSourceIngestion } from "../server/ingestion/service.js";
import {
  buildDeterministicHindiSummary,
  canonicalizeUrl,
  cleanTextEncoding,
  detectLanguage,
  extractIndianNumbersAndAmounts,
  formatTimestampInTimezone,
  parseDateSafe,
} from "../server/normalization/normalize.js";

describe("Phase 2: Source ingestion, normalization, PDF, Hindi, and security", () => {
  it("canonicalizes URLs stripping tracking params while preserving meaningful params", () => {
    const clean = canonicalizeUrl("HTTPS://Example.COM:443/news/article/?utm_source=x&fbclid=y&id=42&page=2#top");
    expect(clean).toBe("https://example.com/news/article?id=42&page=2");
  });

  it("blocks localhost, private IPs, file://, metadata endpoints, and private redirects (SSRF)", async () => {
    await expect(validateOutboundUrl("http://localhost:3000/api")).rejects.toThrow(SsrfBlockedError);
    await expect(validateOutboundUrl("http://127.0.0.1:8080/admin")).rejects.toThrow(SsrfBlockedError);
    await expect(validateOutboundUrl("file:///etc/passwd")).rejects.toThrow(SsrfBlockedError);
    await expect(validateOutboundUrl("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(SsrfBlockedError);

    // DNS resolves to private IP
    await expect(
      validateOutboundUrl("https://evil.example.com/feed.xml", {
        dnsLookup: async () => [{ address: "10.0.0.5" }],
      }),
    ).rejects.toThrow(SsrfBlockedError);

    // Redirect to private IP
    await expect(
      safeFetch("https://public.example.com/start", {
        dnsLookup: async (host) =>
          host === "public.example.com" ? [{ address: "93.184.216.34" }] : [{ address: "192.168.1.1" }],
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { location: "http://192.168.1.1/secret" },
          }),
      }),
    ).rejects.toThrow(SsrfBlockedError);
  });

  it("parses RSS 2.0 and Atom feeds and handles HTTP 304 and malformed XML", async () => {
    const rssXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Battery News</title>
      <item><title>Voltara Q1 update</title><link>https://example.com/a?utm_medium=rss</link>
      <description>Unnamed sources mention 8% pricing review.</description><pubDate>Sat, 12 Dec 2026 01:45:00 GMT</pubDate></item>
    </channel></rss>`;
    const atomXml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Atom Feed</title>
      <entry><title>Atom Entry</title><link rel="alternate" href="https://example.com/atom-1"/><id>tag:1</id>
      <updated>2026-12-12T02:00:00Z</updated><summary>Battery safety circular draft.</summary></entry>
    </feed>`;

    const src = {
      id: "src_1",
      organizationId: DEMO_ORG_ID,
      name: "Test Feed",
      sourceType: "rss",
      url: "https://example.com",
    };

    const rssDocs = parseFeedXml(rssXml, src, "2026-12-12T03:00:00.000Z");
    expect(rssDocs).toHaveLength(1);
    expect(rssDocs[0]?.canonicalUrl).toBe("https://example.com/a");

    const atomDocs = parseFeedXml(atomXml, src, "2026-12-12T03:00:00.000Z");
    expect(atomDocs).toHaveLength(1);
    expect(atomDocs[0]?.canonicalUrl).toBe("https://example.com/atom-1");

    // HTTP 304 Not Modified
    const adapter304 = new RssAdapter({
      dnsLookup: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async () =>
        ({
          status: 304,
          headers: new Headers({ etag: "\"v1\"" }),
          body: null,
        }) as unknown as Response,
    });
    const res304 = await adapter304.fetch({ ...src, feedUrl: "https://example.com/feed.xml", etag: "\"v1\"" });
    expect(res304.ok).toBe(true);
    expect(res304.notModified).toBe(true);

    // Malformed XML
    const adapterBad = new RssAdapter({
      dnsLookup: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async () => new Response("NOT XML AT ALL", { status: 200 }),
    });
    const resBad = await adapterBad.fetch({ ...src, feedUrl: "https://example.com/feed.xml" });
    expect(resBad.ok).toBe(false);
    expect(resBad.error).toContain("Malformed");
  });

  it("extracts HTML cleanly without nav boilerplate, preserves null author/date, and respects paywalls", async () => {
    const html = `<!doctype html><html><head>
      <title>EV TechWire: Voltara pricing</title>
      <link rel="canonical" href="https://evtech.example.com/voltara?utm_source=nav"/>
    </head><body>
      <nav>Home | About | Login | Subscribe | Advertise</nav>
      <main><article><h1>Voltara confirms 8% LFP cell price rise</h1>
      <p>According to unnamed sources familiar with supplier quotes, Voltara is preparing an 8% price increase next quarter due to precursor cost pressures. No official notice has been seen.</p>
      <p>Additional context on Bengaluru pack assemblers evaluating Q1 schedules and inventory buffers.</p>
      </article></main>
    </body></html>`;

    const doc = extractHtmlArticle(html, "https://evtech.example.com/voltara?utm_source=nav", "src_industry_portal", "2026-12-12T03:00:00.000Z");
    expect(doc.canonicalUrl).toBe("https://evtech.example.com/voltara");
    expect(doc.bodyText).toContain("unnamed sources familiar with supplier quotes");
    expect(doc.author).toBeNull();
    expect(doc.publishedAt).toBeNull();

    const paywalledAdapter = new HtmlAdapter({
      dnsLookup: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async () => new Response("Paywall", { status: 402 }),
    });
    const payRes = await paywalledAdapter.fetch({
      id: "src_pay",
      organizationId: DEMO_ORG_ID,
      name: "Paywalled",
      sourceType: "html",
      url: "https://paid.example.com/story",
    });
    expect(payRes.ok).toBe(true);
    expect(payRes.documents[0]?.isPaywalled).toBe(true);
    expect(payRes.documents[0]?.extractionStatus).toBe("paywalled");
  }, 15_000);

  it("extracts real 24-page demo PDF with Page 22 Clause 14.3 and validates size/MIME mismatches", async () => {
    const pdfPath = resolve(process.cwd(), "data", "demo", "bis-draft-battery-safety-amendment-2026.pdf");
    const pdfBytes = new Uint8Array(readFileSync(pdfPath));
    const doc = await extractPdfFromBuffer({
      bytes: pdfBytes,
      filename: "bis-draft-battery-safety-amendment-2026.pdf",
      sourceId: "src_gov_safety_pdf",
      originalUrl: "https://demo.signalbrief.local/docs/bis-draft-battery-safety-amendment-2026.pdf",
      mimeType: "application/pdf",
    });

    expect(doc.pages?.length).toBe(24);
    const page22 = doc.pages?.find((p) => p.pageNumber === 22);
    expect(page22).toBeDefined();
    expect(page22?.textContent).toContain("Clause 14.3.1");
    expect(page22?.textContent).toContain("1.5 mm");

    // Size limit & MIME/magic mismatch checks
    const fakePdf = new TextEncoder().encode("<html>Not a pdf</html>");
    expect(validatePdfUpload({ filename: "evil.pdf", mimeType: "application/pdf", bytes: fakePdf }).ok).toBe(false);
    expect(validatePdfUpload({ filename: "good.pdf", mimeType: "text/html", bytes: pdfBytes }).ok).toBe(false);
    expect(validatePdfUpload({ filename: "big.pdf", mimeType: "application/pdf", bytes: pdfBytes, maxBytes: 100 }).ok).toBe(false);
  });

  it("handles Hindi, Hindi-English mixed text, Indian number formats, encoding cleanup, and timezones", () => {
    const hindiText = "लिथियम कार्बोनेट (Lithium Carbonate) की कीमतें 1,50,000 रुपये प्रति टन से 6.5% गिरीं; कुल निवेश 2.5 crore और 12 lakh रहा।";
    const lang = detectLanguage(hindiText);
    expect(lang.language).toBe("hi-en");

    const nums = extractIndianNumbersAndAmounts(hindiText);
    expect(nums.some((n) => n.normalizedValue === 150000)).toBe(true);
    expect(nums.some((n) => n.normalizedValue === 25_000_000)).toBe(true);

    const summary = buildDeterministicHindiSummary("लिथियम कीमतें तीन महीने के निचले स्तर पर", hindiText);
    expect(summary.translatedTitle.toLowerCase()).toContain("lithium");

    const cleaned = cleanTextEncoding("Broken\uFFFDtext\u0000here");
    expect(cleaned.hadEncodingArtifacts).toBe(true);
    expect(cleaned.text).toBe("Broken text here");

    expect(parseDateSafe("")).toBeNull();
    expect(formatTimestampInTimezone("2026-12-12T02:30:00.000Z", "Asia/Kolkata")).toContain("08:00");
    // Daylight saving timezone test (America/New_York EST vs EDT)
    const winterNy = formatTimestampInTimezone("2026-01-15T15:00:00.000Z", "America/New_York");
    const summerNy = formatTimestampInTimezone("2026-07-15T15:00:00.000Z", "America/New_York");
    expect(winterNy).toContain("10:00");
    expect(summerNy).toContain("11:00");
  });

  it("ingests idempotently, captures snapshots on updates, and guards concurrent runs", async () => {
    const db = openDatabase(":memory:");
    seedProfilesAndSources(db);

    const doc1 = buildManualDocument({
      sourceId: "src_trade_newsletter",
      title: "Voltara update",
      bodyText: "Initial report body text mentioning 8% price note.",
      url: "https://demo.signalbrief.local/manual/1?utm_campaign=t",
    });
    const first = persistRawDocument(db, doc1);
    expect(first.status).toBe("inserted");

    const dup = persistRawDocument(db, doc1);
    expect(dup.status).toBe("duplicate_skipped");

    const updatedDoc = buildManualDocument({
      sourceId: "src_trade_newsletter",
      title: "Voltara update",
      bodyText: "Updated body text clarifying 3% price adjustment below 1 MWh.",
      url: "https://demo.signalbrief.local/manual/1",
    });
    const upd = persistRawDocument(db, updatedDoc);
    expect(upd.status).toBe("updated");
    expect(listAuditLogs(db).some((a) => a.event_type === "article_updated_snapshot_captured")).toBe(true);

    // Concurrent source ingestion guard
    upsertSource(db, {
      id: "src_concurrent",
      organization_id: DEMO_ORG_ID,
      name: "Slow Feed",
      source_type: "rss",
      url: "https://slow.example.com",
      feed_url: "https://slow.example.com/rss.xml",
      language: "en",
      source_category: "trade",
      authority_tier: "specialist_trade",
      enabled: 1,
      poll_interval_minutes: 30,
      etag: null,
      last_modified: null,
      last_cursor: null,
      last_attempt_at: null,
      last_success_at: null,
      last_new_item_at: null,
      last_error: null,
      consecutive_failures: 0,
      status_mode: "configured",
      is_demo_data: 0,
    });

    const slowFetchOptions = {
      dnsLookup: async () => [{ address: "93.184.216.34" }],
      fetchImpl: async () => {
        await new Promise((r) => setTimeout(r, 80));
        return new Response(
          `<rss version="2.0"><channel><item><title>Slow</title><link>https://slow.example.com/1</link><description>Slow feed item body text.</description></item></channel></rss>`,
          { status: 200 },
        );
      },
    };

    const [r1, r2] = await Promise.all([
      runSourceIngestion(db, "src_concurrent", { fetchOptions: slowFetchOptions }),
      runSourceIngestion(db, "src_concurrent", { fetchOptions: slowFetchOptions }),
    ]);

    expect([r1.skippedConcurrent, r2.skippedConcurrent]).toContain(true);
    expect([r1.ok, r2.ok]).toContain(true);
    db.close();
  });
});

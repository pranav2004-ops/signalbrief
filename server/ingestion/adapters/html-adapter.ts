import { createRequire } from "node:module";
import { resolve } from "node:path";
import { Readability } from "@mozilla/readability";

let cachedJSDOM: (typeof import("jsdom"))["JSDOM"] | null = null;
function loadJSDOM(): (typeof import("jsdom"))["JSDOM"] {
  if (cachedJSDOM) {
    return cachedJSDOM;
  }
  const req = createRequire(resolve(process.cwd(), "package.json"));
  const pkgName = ["js", "dom"].join("");
  const mod = req(pkgName) as typeof import("jsdom");
  cachedJSDOM = mod.JSDOM;
  return cachedJSDOM;
}
import {
  canonicalizeUrl,
  cleanTextEncoding,
  detectLanguage,
  parseDateSafe,
} from "../../normalization/normalize.js";
import { safeFetch, type SafeFetchOptions } from "../security.js";
import type { FetchResult, RawDocument, SourceAdapter, SourceConfig, ValidationResult } from "../types.js";

const PAYWALL_PATTERNS = [
  /subscribe to continue reading/i,
  /this article is for subscribers only/i,
  /sign in to read the full/i,
  /paywall/i,
];

export function extractHtmlArticle(
  html: string,
  originalUrl: string,
  sourceId: string,
  fetchedAt: string,
): RawDocument {
  const JSDOM = loadJSDOM();
  const dom = new JSDOM(html, { url: originalUrl });
  const document = dom.window.document;

  const canonicalLink =
    document.querySelector("link[rel='canonical']")?.getAttribute("href") ??
    document.querySelector("meta[property='og:url']")?.getAttribute("content") ??
    originalUrl;

  let resolvedCanonical = originalUrl;
  try {
    resolvedCanonical = canonicalizeUrl(new URL(canonicalLink, originalUrl).toString());
  } catch {
    resolvedCanonical = originalUrl;
  }

  const metaAuthor =
    document.querySelector("meta[name='author']")?.getAttribute("content") ??
    document.querySelector("meta[property='article:author']")?.getAttribute("content") ??
    null;

  const metaPublished =
    document.querySelector("meta[property='article:published_time']")?.getAttribute("content") ??
    document.querySelector("meta[name='publish-date']")?.getAttribute("content") ??
    document.querySelector("time[datetime]")?.getAttribute("datetime") ??
    null;

  const reader = new Readability(document);
  const parsed = reader.parse();

  const rawTitle = parsed?.title || document.title || "Untitled webpage";
  const rawBody = parsed?.textContent || document.body?.textContent || "";

  const cleanTitle = cleanTextEncoding(rawTitle).text;
  const cleanBody = cleanTextEncoding(rawBody);
  const author = cleanTextEncoding(parsed?.byline || metaAuthor || "").text || null;
  const publishedAt = parseDateSafe(metaPublished);

  const isPaywalled =
    PAYWALL_PATTERNS.some((p) => p.test(html)) && cleanBody.text.length < 600;

  const lang = detectLanguage(`${cleanTitle}\n${cleanBody.text}`);
  const extractionStatus = isPaywalled
    ? "paywalled"
    : cleanBody.text.length >= 40
      ? "success"
      : "empty";

  const extractionQuality =
    extractionStatus === "paywalled" || extractionStatus === "empty"
      ? "low"
      : cleanBody.hadEncodingArtifacts
        ? "medium"
        : "high";

  return {
    sourceId,
    originalUrl,
    canonicalUrl: resolvedCanonical,
    title: cleanTitle,
    bodyText: cleanBody.text,
    originalLanguage: lang.language === "unknown" ? "en" : lang.language,
    author,
    publishedAt,
    fetchedAt,
    contentType: "text/html",
    extractionStatus,
    extractionQuality,
    isPaywalled,
    metadata: {
      siteName: parsed?.siteName ?? null,
      excerpt: parsed?.excerpt ?? null,
      hadEncodingArtifacts: cleanBody.hadEncodingArtifacts,
    },
  };
}

export class HtmlAdapter implements SourceAdapter {
  readonly type = "html";
  private readonly fetchOptions: SafeFetchOptions;

  constructor(fetchOptions: SafeFetchOptions = {}) {
    this.fetchOptions = fetchOptions;
  }

  async validate(config: SourceConfig): Promise<ValidationResult> {
    const errors: string[] = [];
    try {
      const u = new URL(config.url);
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        errors.push("URL must use http or https");
      }
    } catch {
      errors.push("Invalid URL");
    }
    return { valid: errors.length === 0, errors };
  }

  async fetch(config: SourceConfig): Promise<FetchResult> {
    try {
      const res = await safeFetch(config.url, this.fetchOptions);
      if (res.status === 401 || res.status === 402 || res.status === 403) {
        const fetchedAt = new Date().toISOString();
        return {
          ok: true,
          notModified: false,
          httpStatus: res.status,
          documents: [
            {
              sourceId: config.id,
              originalUrl: config.url,
              canonicalUrl: canonicalizeUrl(config.url),
              title: config.name,
              bodyText: "",
              originalLanguage: config.language ?? "en",
              author: null,
              publishedAt: null,
              fetchedAt,
              contentType: "text/html",
              extractionStatus: "paywalled",
              extractionQuality: "unavailable",
              isPaywalled: true,
              metadata: { httpStatus: res.status, note: "Access restricted; not bypassed per policy" },
            },
          ],
        };
      }
      if (res.status < 200 || res.status >= 300) {
        return {
          ok: false,
          notModified: false,
          httpStatus: res.status,
          documents: [],
          error: `HTTP ${res.status} fetching HTML page`,
        };
      }

      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      if (contentType && !contentType.includes("html") && !contentType.includes("text/plain") && !contentType.includes("xhtml")) {
        return {
          ok: false,
          notModified: false,
          httpStatus: res.status,
          documents: [],
          error: `Unexpected content-type for HTML adapter: ${contentType}`,
        };
      }

      const html = new TextDecoder("utf-8", { fatal: false }).decode(res.body);
      const doc = extractHtmlArticle(html, res.finalUrl, config.id, new Date().toISOString());

      return {
        ok: true,
        notModified: false,
        httpStatus: res.status,
        documents: [doc],
      };
    } catch (error) {
      return {
        ok: false,
        notModified: false,
        documents: [],
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

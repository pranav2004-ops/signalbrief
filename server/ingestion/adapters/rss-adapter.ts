import { XMLParser } from "fast-xml-parser";
import {
  canonicalizeUrl,
  cleanTextEncoding,
  detectLanguage,
  parseDateSafe,
} from "../../normalization/normalize.js";
import { safeFetch, type SafeFetchOptions } from "../security.js";
import type { FetchResult, RawDocument, SourceAdapter, SourceConfig, ValidationResult } from "../types.js";

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'");
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

export function unwrapFeedLinkUrl(rawLink: string): string {
  const trimmed = rawLink.trim();
  if (!trimmed) return trimmed;
  try {
    const parsed = new URL(trimmed);
    // Unwrap Google Alerts / Google redirect URLs (`https://www.google.com/url?...&url=https://...`)
    if (/(?:^|\.)google\.[a-z.]+$/i.test(parsed.hostname) && parsed.pathname === "/url") {
      const target = parsed.searchParams.get("url") || parsed.searchParams.get("q");
      if (target && /^https?:\/\//i.test(target)) {
        return target;
      }
    }
  } catch {
    // Return original when not a full URL
  }
  return trimmed;
}

function extractTextField(val: unknown): string {
  if (typeof val === "string") return val;
  if (typeof val === "number") return String(val);
  if (val && typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj["#text"] === "string") return obj["#text"];
    if (typeof obj["__cdata"] === "string") return obj["__cdata"];
  }
  return "";
}

export function parseFeedXml(xmlText: string, source: SourceConfig, fetchedAt: string): RawDocument[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    trimValues: true,
    parseTagValue: false,
  });

  const doc = parser.parse(xmlText) as Record<string, unknown>;
  const docs: RawDocument[] = [];

  // RSS 2.0 / 1.0
  const rss = doc.rss as Record<string, unknown> | undefined;
  const channel = (rss?.channel ?? doc.channel) as Record<string, unknown> | undefined;
  if (channel && channel.item !== undefined) {
    for (const item of asArray(channel.item as Record<string, unknown> | Array<Record<string, unknown>>)) {
      const rawTitle = extractTextField(item.title);
      const rawLink = unwrapFeedLinkUrl(extractTextField(item.link) || extractTextField(item.guid));
      const rawDesc = extractTextField(item["content:encoded"]) || extractTextField(item.description);
      const author = extractTextField(item.author) || extractTextField(item["dc:creator"]) || null;
      const pubDate = parseDateSafe(extractTextField(item.pubDate) || extractTextField(item["dc:date"]));

      if (!rawTitle && !rawDesc) continue;
      const cleanTitle = cleanTextEncoding(stripHtmlTags(rawTitle)).text || "(Untitled feed item)";
      const cleanBody = cleanTextEncoding(stripHtmlTags(rawDesc)).text;
      const originalUrl = rawLink || `${source.url}#${encodeURIComponent(cleanTitle.slice(0, 40))}`;
      let canonicalUrl = originalUrl;
      try {
        canonicalUrl = canonicalizeUrl(originalUrl);
      } catch {
        canonicalUrl = originalUrl;
      }
      const lang = detectLanguage(`${cleanTitle}\n${cleanBody}`);

      docs.push({
        sourceId: source.id,
        originalUrl,
        canonicalUrl,
        title: cleanTitle,
        bodyText: cleanBody || cleanTitle,
        originalLanguage: lang.language === "unknown" ? (source.language ?? "en") : lang.language,
        author: author ? cleanTextEncoding(author).text : null,
        publishedAt: pubDate,
        fetchedAt,
        contentType: "application/rss+xml",
        extractionStatus: cleanBody ? "success" : "partial",
        extractionQuality: cleanBody.length > 80 ? "high" : "medium",
        isPaywalled: false,
        metadata: {
          feedFormat: "rss",
          guid: extractTextField(item.guid) || null,
        },
      });
    }
    return docs;
  }

  // Atom 1.0
  const feed = doc.feed as Record<string, unknown> | undefined;
  if (feed && feed.entry !== undefined) {
    for (const entry of asArray(feed.entry as Record<string, unknown> | Array<Record<string, unknown>>)) {
      const rawTitle = extractTextField(entry.title);
      const links = asArray(entry.link as Record<string, unknown> | Array<Record<string, unknown>>);
      const altLink = links.find((l) => l["@_rel"] === "alternate" || !l["@_rel"]) ?? links[0];
      const rawLink = unwrapFeedLinkUrl((altLink?.["@_href"] as string | undefined) ?? extractTextField(entry.id));
      const rawBody = extractTextField(entry.content) || extractTextField(entry.summary);
      const authorObj = entry.author as Record<string, unknown> | undefined;
      const author = extractTextField(authorObj?.name) || null;
      const pubDate = parseDateSafe(extractTextField(entry.published) || extractTextField(entry.updated));

      if (!rawTitle && !rawBody) continue;
      const cleanTitle = cleanTextEncoding(stripHtmlTags(rawTitle)).text || "(Untitled atom entry)";
      const cleanBody = cleanTextEncoding(stripHtmlTags(rawBody)).text;
      const originalUrl = rawLink || `${source.url}#${encodeURIComponent(cleanTitle.slice(0, 40))}`;
      let canonicalUrl = originalUrl;
      try {
        canonicalUrl = canonicalizeUrl(originalUrl);
      } catch {
        canonicalUrl = originalUrl;
      }
      const lang = detectLanguage(`${cleanTitle}\n${cleanBody}`);

      docs.push({
        sourceId: source.id,
        originalUrl,
        canonicalUrl,
        title: cleanTitle,
        bodyText: cleanBody || cleanTitle,
        originalLanguage: lang.language === "unknown" ? (source.language ?? "en") : lang.language,
        author: author ? cleanTextEncoding(author).text : null,
        publishedAt: pubDate,
        fetchedAt,
        contentType: "application/atom+xml",
        extractionStatus: cleanBody ? "success" : "partial",
        extractionQuality: cleanBody.length > 80 ? "high" : "medium",
        isPaywalled: false,
        metadata: {
          feedFormat: "atom",
          atomId: extractTextField(entry.id) || null,
          updated: extractTextField(entry.updated) || null,
        },
      });
    }
    return docs;
  }

  throw new Error("Malformed or unsupported RSS/Atom XML: missing <rss><channel> or <feed>");
}

export class RssAdapter implements SourceAdapter {
  readonly type = "rss";
  private readonly fetchOptions: SafeFetchOptions;

  constructor(fetchOptions: SafeFetchOptions = {}) {
    this.fetchOptions = fetchOptions;
  }

  async validate(config: SourceConfig): Promise<ValidationResult> {
    const errors: string[] = [];
    const target = config.feedUrl || config.url;
    try {
      const u = new URL(target);
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        errors.push("Feed URL must use http or https");
      }
    } catch {
      errors.push("Invalid feed URL");
    }
    return { valid: errors.length === 0, errors };
  }

  async fetch(config: SourceConfig, cursor?: string): Promise<FetchResult> {
    const target = config.feedUrl || config.url;
    const headers: Record<string, string> = {};
    if (config.etag) headers["If-None-Match"] = config.etag;
    if (config.lastModified) headers["If-Modified-Since"] = config.lastModified;

    try {
      const res = await safeFetch(target, { ...this.fetchOptions, headers });
      if (res.notModified) {
        return {
          ok: true,
          notModified: true,
          httpStatus: 304,
          etag: config.etag ?? null,
          lastModified: config.lastModified ?? null,
          nextCursor: cursor ?? config.lastCursor ?? null,
          documents: [],
        };
      }
      if (res.status < 200 || res.status >= 300) {
        return {
          ok: false,
          notModified: false,
          httpStatus: res.status,
          documents: [],
          error: `HTTP ${res.status} fetching RSS/Atom feed`,
        };
      }

      const xmlText = new TextDecoder("utf-8", { fatal: false }).decode(res.body);
      if (!xmlText.trim().startsWith("<")) {
        return {
          ok: false,
          notModified: false,
          httpStatus: res.status,
          documents: [],
          error: "Malformed RSS/Atom payload: response is not XML",
        };
      }

      const fetchedAt = new Date().toISOString();
      const documents = parseFeedXml(xmlText, config, fetchedAt);
      const newestUrl = documents[0]?.canonicalUrl ?? cursor ?? config.lastCursor ?? null;

      return {
        ok: true,
        notModified: false,
        httpStatus: res.status,
        etag: res.headers.get("etag") ?? config.etag ?? null,
        lastModified: res.headers.get("last-modified") ?? config.lastModified ?? null,
        nextCursor: newestUrl,
        documents,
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

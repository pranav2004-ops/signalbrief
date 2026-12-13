import { createRequire } from "node:module";
import { resolve } from "node:path";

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

export function normalizeTelegramChannelWebUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  const segs = parsed.pathname.split("/").filter(Boolean);
  if (segs[0] === "s" && segs[1]) {
    return `https://t.me/s/${segs[1]}`;
  }
  if (segs[0]) {
    return `https://t.me/s/${segs[0]}`;
  }
  return rawUrl;
}

export function parsePublicTelegramHtml(
  html: string,
  source: SourceConfig,
  fetchedAt: string,
): RawDocument[] {
  const JSDOM = loadJSDOM();
  const dom = new JSDOM(html, { url: source.url });
  const doc = dom.window.document;
  const channelTitle =
    cleanTextEncoding(doc.querySelector(".tgme_channel_info_header_title")?.textContent ?? "").text ||
    source.name;

  const wraps = Array.from(doc.querySelectorAll(".tgme_widget_message_wrap"));
  const docs: RawDocument[] = [];

  for (const wrap of wraps.slice(-15)) {
    const msgEl = wrap.querySelector(".tgme_widget_message");
    const postId = msgEl?.getAttribute("data-post") ?? "";
    const textEl = wrap.querySelector(".tgme_widget_message_text");
    const rawBody = cleanTextEncoding(textEl?.textContent ?? "").text;
    if (!rawBody || rawBody.length < 25) continue;

    const timeEl = wrap.querySelector("time[datetime]");
    const publishedAt = parseDateSafe(timeEl?.getAttribute("datetime") ?? null);
    const linkEl = wrap.querySelector("a.tgme_widget_message_date") as HTMLAnchorElement | null;
    const postUrl = linkEl?.href || (postId ? `https://t.me/${postId}` : `${source.url}#${docs.length + 1}`);
    const canonicalUrl = canonicalizeUrl(postUrl);

    const firstSentence = rawBody.split(/(?<=[.!?।])\s+|\n/)[0]?.trim() || rawBody.slice(0, 90);
    const title = firstSentence.slice(0, 140);
    const lang = detectLanguage(rawBody);

    docs.push({
      sourceId: source.id,
      originalUrl: postUrl,
      canonicalUrl,
      title,
      bodyText: rawBody,
      originalLanguage: lang.language === "unknown" ? (source.language ?? "en") : lang.language,
      author: channelTitle,
      publishedAt,
      fetchedAt,
      contentType: "text/html",
      extractionStatus: "success",
      extractionQuality: rawBody.length > 80 ? "high" : "medium",
      isPaywalled: false,
      metadata: {
        channelFormat: "telegram_public_preview",
        postId: postId || null,
      },
    });
  }

  return docs;
}

export class TelegramPublicAdapter implements SourceAdapter {
  readonly type = "telegram_public";
  private readonly fetchOptions: SafeFetchOptions;

  constructor(fetchOptions: SafeFetchOptions = {}) {
    this.fetchOptions = fetchOptions;
  }

  async validate(config: SourceConfig): Promise<ValidationResult> {
    const errors: string[] = [];
    try {
      const u = new URL(config.url);
      if (u.protocol !== "https:" && u.protocol !== "http:") {
        errors.push("Telegram public URL must use http/https");
      }
      if (!/(?:^|\.)t\.me$|telegram\.me$/i.test(u.hostname)) {
        errors.push("Telegram public adapter expects a t.me/s/<channel> URL");
      }
    } catch {
      errors.push("Invalid Telegram channel URL");
    }
    return { valid: errors.length === 0, errors };
  }

  async fetch(config: SourceConfig): Promise<FetchResult> {
    try {
      const target = normalizeTelegramChannelWebUrl(config.url);
      const res = await safeFetch(target, { ...this.fetchOptions });
      const fetchedAt = new Date().toISOString();
      if (res.status < 200 || res.status >= 300) {
        return {
          ok: false,
          notModified: false,
          httpStatus: res.status,
          documents: [],
          error: `HTTP ${res.status} fetching public Telegram channel ${target}`,
        };
      }
      const html = new TextDecoder("utf-8", { fatal: false }).decode(res.body);
      const docs = parsePublicTelegramHtml(html, { ...config, url: res.finalUrl || target }, fetchedAt);
      return {
        ok: true,
        notModified: false,
        httpStatus: res.status,
        documents: docs,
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

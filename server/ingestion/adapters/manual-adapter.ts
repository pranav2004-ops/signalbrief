import {
  canonicalizeUrl,
  cleanTextEncoding,
  detectLanguage,
  parseDateSafe,
} from "../../normalization/normalize.js";
import type { RawDocument } from "../types.js";

export interface ManualTextInput {
  readonly sourceId: string;
  readonly title: string;
  readonly bodyText: string;
  readonly url?: string;
  readonly author?: string | null;
  readonly publishedAt?: string | null;
  readonly sourceTypeLabel?: string;
  readonly language?: string;
}

export function buildManualDocument(input: ManualTextInput): RawDocument {
  const cleanTitle = cleanTextEncoding(input.title).text || "User-supplied signal";
  const cleanBody = cleanTextEncoding(input.bodyText);
  const fetchedAt = new Date().toISOString();
  const rawUrl = input.url?.trim() || `manual://user-supplied/${encodeURIComponent(cleanTitle.slice(0, 48).toLowerCase().replace(/\s+/g, "-"))}`;

  let canonicalUrl = rawUrl;
  if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
    try {
      canonicalUrl = canonicalizeUrl(rawUrl);
    } catch {
      canonicalUrl = rawUrl;
    }
  }

  const lang = detectLanguage(`${cleanTitle}\n${cleanBody.text}`);

  return {
    sourceId: input.sourceId,
    originalUrl: rawUrl,
    canonicalUrl,
    title: cleanTitle,
    bodyText: cleanBody.text,
    originalLanguage: input.language ?? (lang.language === "unknown" ? "en" : lang.language),
    author: input.author ? cleanTextEncoding(input.author).text : null,
    publishedAt: parseDateSafe(input.publishedAt ?? null),
    fetchedAt,
    contentType: "text/plain",
    extractionStatus: cleanBody.text.length > 0 ? "success" : "empty",
    extractionQuality: cleanBody.hadEncodingArtifacts ? "medium" : "high",
    isPaywalled: false,
    isUserSupplied: true,
    metadata: {
      userSupplied: true,
      sourceTypeLabel: input.sourceTypeLabel ?? "manual",
      hadEncodingArtifacts: cleanBody.hadEncodingArtifacts,
    },
  };
}

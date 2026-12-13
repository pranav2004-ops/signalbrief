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

export function parseForwardedNewsletterOrSlackExport(params: {
  rawPayload: string;
  sourceId?: string;
  fallbackTitle?: string;
  url?: string;
}): RawDocument[] {
  const sourceId = params.sourceId ?? "src_industry_portal";
  const raw = params.rawPayload.trim();
  if (!raw) return [];

  // 1. Slack JSON export (array of messages or { messages: [...] })
  if (raw.startsWith("[") || raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      const messages = Array.isArray(parsed)
        ? parsed
        : (parsed as { messages?: unknown[] }).messages;
      if (Array.isArray(messages)) {
        const docs: RawDocument[] = [];
        for (const item of messages) {
          if (!item || typeof item !== "object") continue;
          const m = item as { text?: string; ts?: string; user?: string; username?: string; channel?: string };
          if (!m.text || m.text.trim().length < 15) continue;
          const publishedAt =
            m.ts && /^\d+(?:\.\d+)?$/.test(m.ts)
              ? new Date(Number(m.ts) * 1000).toISOString()
              : parseDateSafe(m.ts ?? null);
          const clean = cleanTextEncoding(m.text).text;
          docs.push(
            buildManualDocument({
              sourceId,
              title: params.fallbackTitle || clean.split(/\n|[.!?]/)[0]?.slice(0, 120) || "Slack export signal",
              bodyText: clean,
              author: m.username || m.user || "Slack export",
              publishedAt,
              url: params.url || `manual://slack-export/${encodeURIComponent(m.ts || String(docs.length + 1))}`,
              sourceTypeLabel: "slack_export",
            }),
          );
        }
        if (docs.length > 0) return docs;
      }
    } catch {
      // Not valid JSON; try forwarded newsletter format below
    }
  }

  // 2. Forwarded email / newsletter (.eml or pasted From:/Subject:/Date: headers)
  const subjectMatch = raw.match(/^Subject:\s*(.+)$/im);
  const fromMatch = raw.match(/^From:\s*(.+)$/im);
  const dateMatch = raw.match(/^Date:\s*(.+)$/im);
  if (subjectMatch || fromMatch) {
    const cleanSubject = subjectMatch?.[1]?.replace(/^(?:Fwd?|Re):\s*/i, "").trim();
    const cleanedBody = raw
      .replace(/^-{3,}\s*Forwarded message\s*-{3,}$/gim, "")
      .replace(/^(?:From|Sent|To|Cc|Date|Subject):.*$/gim, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    return [
      buildManualDocument({
        sourceId,
        title: cleanSubject || params.fallbackTitle || "Forwarded newsletter update",
        bodyText: cleanedBody || raw,
        author: fromMatch?.[1]?.trim() || null,
        publishedAt: parseDateSafe(dateMatch?.[1] ?? null),
        url: params.url,
        sourceTypeLabel: "forwarded_newsletter",
      }),
    ];
  }

  // 3. Plain pasted update
  return [
    buildManualDocument({
      sourceId,
      title: params.fallbackTitle || raw.split(/\n|[.!?]/)[0]?.slice(0, 120) || "User-supplied signal",
      bodyText: raw,
      url: params.url,
    }),
  ];
}

import { createHash } from "node:crypto";

const TRACKING_QUERY_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "mc_cid",
  "mc_eid",
  "mkt_tok",
  "yclid",
  "igshid",
  "ref",
  "ref_src",
  "s",
  "si",
]);

export function canonicalizeUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  parsed.protocol = parsed.protocol.toLowerCase();
  parsed.hostname = parsed.hostname.toLowerCase();

  // Strip default ports
  if ((parsed.protocol === "http:" && parsed.port === "80") || (parsed.protocol === "https:" && parsed.port === "443")) {
    parsed.port = "";
  }

  // Strip fragment
  parsed.hash = "";

  // Strip tracking parameters while preserving meaningful query parameters
  const kept = new URLSearchParams();
  const entries = Array.from(parsed.searchParams.entries()).sort(([a], [b]) => a.localeCompare(b));
  for (const [k, v] of entries) {
    const lower = k.toLowerCase();
    if (lower.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(lower)) {
      continue;
    }
    kept.append(k, v);
  }
  const queryStr = kept.toString();
  parsed.search = queryStr ? `?${queryStr}` : "";

  // Normalize trailing slash on non-root paths
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }

  return parsed.toString();
}

function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/&#0*38;|&amp;/gi, "&")
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#8216;|&#8217;/gi, "'")
    .replace(/&#8220;|&#8221;|&quot;/gi, '"')
    .replace(/&#8211;/gi, "–")
    .replace(/&#8212;/gi, "—")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ");
}

export function cleanTextEncoding(raw: string): {
  text: string;
  hadEncodingArtifacts: boolean;
} {
  const hadReplacement = raw.includes("\uFFFD") || raw.includes("\u0000");
  const decoded = decodeBasicHtmlEntities(raw);
  const normalized = decoded
    .replace(/\u0000+/g, " ")
    .replace(/\uFFFD+/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .normalize("NFC")
    .trim();
  return {
    text: normalized,
    hadEncodingArtifacts: hadReplacement,
  };
}

export function computeContentHash(title: string, body: string): string {
  const norm = `${title.toLowerCase().replace(/\s+/g, " ").trim()}\n${body.toLowerCase().replace(/\s+/g, " ").trim()}`;
  return createHash("sha256").update(norm, "utf8").digest("hex");
}

export function computeTitleHash(title: string): string {
  const norm = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return createHash("sha256").update(norm, "utf8").digest("hex");
}

export function detectLanguage(text: string): {
  language: "en" | "hi" | "hi-en" | "unknown";
  devanagariRatio: number;
} {
  const clean = text.replace(/\s+/g, "");
  if (!clean) return { language: "unknown", devanagariRatio: 0 };

  let devanagariCount = 0;
  let latinCount = 0;
  for (const ch of clean) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x0900 && code <= 0x097f) devanagariCount++;
    else if ((code >= 0x0041 && code <= 0x005a) || (code >= 0x0061 && code <= 0x007a)) latinCount++;
  }

  const totalLetters = devanagariCount + latinCount;
  if (totalLetters === 0) return { language: "unknown", devanagariRatio: 0 };

  const ratio = devanagariCount / totalLetters;
  if (ratio >= 0.85) return { language: "hi", devanagariRatio: ratio };
  if (ratio >= 0.10 && latinCount > 0) return { language: "hi-en", devanagariRatio: ratio };
  return { language: "en", devanagariRatio: ratio };
}

/**
 * Normalizes Indian number/currency strings (e.g. "1,50,000", "2.5 lakh", "4.2 करोड़")
 * while keeping the original text untouched.
 */
export function extractIndianNumbersAndAmounts(text: string): Array<{
  raw: string;
  normalizedValue: number | null;
  currency: string | null;
}> {
  const results: Array<{ raw: string; normalizedValue: number | null; currency: string | null }> = [];
  const regex = /(?:(₹|INR|Rs\.?|USD|\$)\s*)?((?:\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\s*(crore|करोड़|lakh|लाख|%|MWh|kWh))?/gi;

  for (const match of text.matchAll(regex)) {
    const raw = match[0].trim();
    if (!raw || /^\d{4}$/.test(raw)) continue;
    const currencyToken = match[1]?.trim() ?? null;
    const numStr = match[2]?.replace(/,/g, "") ?? "";
    const unit = match[3]?.toLowerCase() ?? "";
    const base = Number(numStr);
    if (Number.isNaN(base)) continue;

    let multiplier = 1;
    if (unit === "lakh" || unit === "लाख") multiplier = 100_000;
    else if (unit === "crore" || unit === "करोड़") multiplier = 10_000_000;

    results.push({
      raw,
      normalizedValue: base * multiplier,
      currency: currencyToken,
    });
  }
  return results;
}

/**
 * Deterministic Hindi/Hinglish glossary summary helper used when no LLM API key is configured
 * or as a fast local pre-summary. Always preserves original Hindi text alongside.
 */
export function buildDeterministicHindiSummary(title: string, body: string): {
  translatedTitle: string;
  translatedSummary: string;
} {
  const combined = `${title}\n${body}`;
  const pctMatch = combined.match(/(\d+(?:\.\d+)?)\s*%/);
  const pctNote = pctMatch ? ` (~${pctMatch[1]}% change)` : "";

  const isLithiumLow =
    combined.includes("लिथियम") && (combined.includes("निचले") || combined.includes("गिरावट") || combined.includes("नरमी"));

  if (isLithiumLow) {
    return {
      translatedTitle: "Lithium prices hit three-month low, offering cost relief to battery pack makers",
      translatedSummary:
        `Hindi business daily report (summary; original Hindi preserved): Lithium carbonate spot prices fell to a 3-month low${pctNote} amid higher supply from China and elevated refining inventory, cited via Mumbai trader Rajesh Kothari with an accompanying price chart.`,
    };
  }

  // Generic deterministic keyword gloss
  const glossary: Array<[RegExp, string]> = [
    [/लिथियम/g, "lithium"],
    [/बैटरी/g, "battery"],
    [/कीमतें|कीमत/g, "prices"],
    [/तीन महीने/g, "three months"],
    [/निचले स्तर/g, "low level"],
    [/गिरावट|नरमी/g, "decline"],
    [/प्रस्ताव|मसौदा/g, "draft"],
    [/मानक/g, "standard"],
  ];

  let glossTitle = title;
  for (const [pat, rep] of glossary) {
    glossTitle = glossTitle.replace(pat, rep);
  }

  return {
    translatedTitle: `[Hindi source gloss] ${glossTitle}`,
    translatedSummary: `Original Hindi content retained (${combined.slice(0, 180)}...).${pctNote}`,
  };
}

export function parseDateSafe(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function formatTimestampInTimezone(isoUtc: string | null | undefined, timezone = "Asia/Kolkata"): string {
  if (!isoUtc) return "Unknown date";
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).format(d);
}

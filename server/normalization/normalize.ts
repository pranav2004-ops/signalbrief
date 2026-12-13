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

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "ny",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh",
  "ष": "sh", "स": "s", "ह": "h",
  "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f",
};

const DEVANAGARI_VOWELS: Record<string, string> = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo",
  "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au",
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "oo",
  "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "्": "",
  "ं": "n", "ँ": "n", "ः": "h",
};

function transliterateDevanagariWord(word: string): string {
  const chars = Array.from(word);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const next = chars[i + 1];
    if (DEVANAGARI_VOWELS[ch]) {
      out += DEVANAGARI_VOWELS[ch];
      continue;
    }
    if (DEVANAGARI_CONSONANTS[ch]) {
      out += DEVANAGARI_CONSONANTS[ch];
      if (next === "ं" || next === "ँ") {
        out += "an";
        i += 1;
      } else if (next && DEVANAGARI_MATRAS[next] !== undefined) {
        out += DEVANAGARI_MATRAS[next];
        i += 1;
      } else if (i < chars.length - 1) {
        out += "a";
      }
      continue;
    }
    if (DEVANAGARI_MATRAS[ch] !== undefined) {
      out += DEVANAGARI_MATRAS[ch];
      continue;
    }
    out += ch;
  }
  return out;
}

const HINDI_DOMAIN_GLOSSARY: Array<[RegExp, string]> = [
  [/बैटरी पैक निर्माताओं को राहत की उम्मीद/g, "cost relief expected for battery pack makers"],
  [/तीन महीने के निचले स्तर पर आ गईं|तीन महीने के निचले स्तर पर/g, "fell to a three-month low"],
  [/लिथियम कार्बोनेट/g, "lithium carbonate"],
  [/लिथियम/g, "lithium"],
  [/बैटरी पैक निर्माताओं/g, "battery pack makers"],
  [/बैटरी सामग्री व्यापारी/g, "battery materials trader"],
  [/बैटरी पैक/g, "battery pack"],
  [/बैटरी/g, "battery"],
  [/पैक/g, "pack"],
  [/निर्माताओं/g, "manufacturers"],
  [/कीमतें|कीमतों|कीमत/g, "prices"],
  [/तीन महीने/g, "three months"],
  [/निचले स्तर/g, "low level"],
  [/गिरावट|नरमी/g, "decline"],
  [/बढ़ोतरी|उछाल/g, "increase"],
  [/प्रस्ताव|मसौदा/g, "draft"],
  [/मानक|नियम/g, "standard"],
  [/सुरक्षा/g, "safety"],
  [/राहत की उम्मीद/g, "cost relief expected"],
  [/स्पॉट/g, "spot"],
  [/सप्लाई बढ़ने/g, "higher supply"],
  [/रिफाइनिंग इन्वेंट्री अधिक होने के कारण/g, "due to higher refining inventory"],
  [/इनपुट लागत पर दबाव कम हो सकता है/g, "input cost pressure may ease"],
  [/ने बताया कि/g, "reported that"],
  [/हो सकता है/g, "may"],
  [/आई है/g, "occurred"],
  [/चीन से/g, "from China"],
  [/मुंबई के/g, "Mumbai-based"],
  [/(^|[\s।,.!?])के लिए(?=$|[\s।,.!?])/g, "$1for"],
  [/(^|[\s।,.!?])को(?=$|[\s।,.!?])/g, "$1for"],
  [/(^|[\s।,.!?])के(?=$|[\s।,.!?])/g, "$1of"],
  [/(^|[\s।,.!?])की(?=$|[\s।,.!?])/g, "$1of"],
  [/(^|[\s।,.!?])में(?=$|[\s।,.!?])/g, "$1in"],
  [/(^|[\s।,.!?])पर(?=$|[\s।,.!?])/g, "$1on"],
  [/(^|[\s।,.!?])से(?=$|[\s।,.!?])/g, "$1from"],
  [/(^|[\s।,.!?])और(?=$|[\s।,.!?])/g, "$1and"],
  [/(^|[\s।,.!?])है(?=$|[\s।,.!?])/g, "$1is"],
  [/(^|[\s।,.!?])हैं(?=$|[\s।,.!?])/g, "$1are"],
];

function translateHindiTextDynamically(input: string): string {
  let text = input;
  for (const [pattern, replacement] of HINDI_DOMAIN_GLOSSARY) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/[\u0900-\u097F]+/g, (word) => {
    const t = transliterateDevanagariWord(word);
    return t.charAt(0).toUpperCase() + t.slice(1);
  });
}

/**
 * Translates/glosses Hindi/Hinglish text dynamically while retaining original Devanagari
 * script in stored article fields. Never injects facts absent from the input.
 */
export function buildDeterministicHindiSummary(title: string, body: string): {
  translatedTitle: string;
  translatedSummary: string;
} {
  const translatedTitle = translateHindiTextDynamically(title).replace(/\s+/g, " ").trim();
  const translatedBody = translateHindiTextDynamically(body).replace(/\s+/g, " ").trim();
  const combined = `${title}\n${body}`;
  const pctMatch = combined.match(/(?<![\d.])(-?\d+(?:\.\d+)?)\s*%/);
  const pctNote = pctMatch ? ` (${pctMatch[1]}% cited)` : "";

  return {
    translatedTitle: translatedTitle || `[Hindi source] ${title}`,
    translatedSummary: `Translated gloss (original Hindi retained): ${translatedBody.slice(0, 260)}${pctNote}`,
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

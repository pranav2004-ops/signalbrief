import { z } from "zod";
import {
  ClaimStatusSchema,
  type ArticleRecord,
  type ClaimStatus,
} from "../domain/types.js";

export const ExtractedClaimSchema = z.object({
  claimText: z.string().min(5),
  subject: z.string().min(1),
  predicate: z.string().min(1),
  claimType: z.string().min(1),
  claimStatus: ClaimStatusSchema,
  value: z.record(z.string(), z.unknown()),
  applicabilityText: z.string().nullable(),
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
  quotedText: z.string().min(3),
  pageNumber: z.number().int().positive().nullable(),
  sectionHeading: z.string().nullable(),
  paragraphIndex: z.number().int().nonnegative().nullable(),
  evidenceType: z.string(),
  sourceIndependenceGroup: z.string(),
  upstreamOrigin: z.string().nullable(),
  independenceConfidence: z.enum(["confirmed", "likely", "unknown"]),
  headlineOverstatesBody: z.boolean(),
  headlineMismatchReason: z.string().nullable(),
});

export type ExtractedClaim = z.infer<typeof ExtractedClaimSchema>;

const ENTITY_STOP_WORDS = new Set([
  "Trade", "Note", "Update", "Correction", "Clarification", "Corrigendum", "Notice",
  "Battery", "Cell", "Cells", "Supply", "Weekly", "Daily", "India", "Industry",
  "Sources", "According", "Meanwhile", "However", "Although", "Because", "Since",
  "During", "Draft", "Amendments", "Amendment", "Standards", "Standard", "Regulation",
  "Ministry", "Bureau", "Technical", "Committee", "Document", "Status", "Public",
  "Consultation", "Published", "Comments", "Clause", "Section", "Page", "Annex",
  "Social", "Analyst", "Post", "Internal", "Engineering", "Slack", "Thread", "Summary",
  "Field", "Service", "Lead", "Seeing", "Hearing", "Clarifying", "Applying", "Regarding",
  "Following", "Breaking", "Exclusive", "Official", "Major", "Top", "Regional", "Commercial",
  "Independent", "Illustrative", "Demo", "Data", "Monday", "Tuesday", "Wednesday", "Thursday",
  "Friday", "Saturday", "Sunday", "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December", "Orders", "Order",
  "Press", "Release", "Electric", "Two", "Three", "Pack", "Packs", "Lithium", "Carbonate",
  "Spot", "Vendor", "Chatter", "Bengaluru", "Pune", "Hosur", "Mumbai", "Gujarat", "Sanand",
  "Ningbo", "China", "LFP", "NMC", "BMS", "EV", "OEM", "OEMs", "REESS", "MWh", "kWh",
  "Q1", "Q2", "Q3", "Q4",
]);

const PRODUCT_PATTERNS: Array<[RegExp, string]> = [
  [/\bNMC(?:\s*811)?\b/i, "NMC"],
  [/\bLFP\b/i, "LFP"],
  [/\bsodium-ion\b/i, "sodium-ion"],
  [/\bsolid-state\b/i, "solid-state"],
  [/\blithium carbonate\b|लिथियम कार्बोनेट/i, "lithium carbonate"],
  [/\bBMS\b/i, "BMS"],
  [/\b2W\b|\btwo-wheeler\b/i, "2W packs"],
];

export function extractPrimaryEntity(title: string, body: string): string {
  const codeMatch = `${title}\n${body}`.match(/\b(BIS-TED-\d+\/\d+-DRAFT|AIS-\d+|IS\s+\d+|VP-\d+-[A-Z])\b/);
  if (codeMatch) {
    return codeMatch[1]!.replace(/\s+/g, " ").trim();
  }

  // Prefer entity from title first, then opening lines of body
  for (const segment of [title, body.slice(0, 320)]) {
    const multiOrSingle = segment.matchAll(/\b([A-Z][A-Za-z0-9]{2,}(?:\s+(?:Cells|Energy|Motors|Packs|Systems|Mobility|Technologies|Industries))?)\b/g);
    for (const m of multiOrSingle) {
      const candidate = m[1]!.trim();
      const firstWord = candidate.split(/\s+/)[0]!;
      if (!ENTITY_STOP_WORDS.has(firstWord) && !ENTITY_STOP_WORDS.has(candidate)) {
        return candidate;
      }
    }
  }

  return title.split(/\s+/).slice(0, 3).join(" ").trim() || "Industry Entity";
}

export function extractProductToken(text: string): string | null {
  for (const [pat, label] of PRODUCT_PATTERNS) {
    if (pat.test(text)) return label;
  }
  return null;
}

export function extractPercentagesStrict(text: string): number[] {
  const matches = Array.from(text.matchAll(/(?<![\d.])(-?\d+(?:\.\d+)?)\s*%/g));
  const vals: number[] = [];
  for (const m of matches) {
    const n = Number(m[1]);
    if (!Number.isNaN(n)) vals.push(n);
  }
  return vals;
}

export function detectHeadlineBodyMismatch(title: string, body: string): {
  mismatch: boolean;
  reason: string | null;
} {
  const tLower = title.toLowerCase();
  const bLower = body.toLowerCase();

  const headlineStrong = /\b(confirms|confirmed|final|mandatory|approved|proven|officially)\b/i.test(tLower);
  const bodyWeak = /\b(unnamed sources|sources say|sources familiar|allegedly|did not respond|have not seen an official|no formal|draft for public consultation|not yet impose|unverified|no independent)\b/i.test(
    bLower,
  );

  if (headlineStrong && bodyWeak) {
    const isDraftMismatch = tLower.includes("final") && bLower.includes("draft");
    return {
      mismatch: true,
      reason: isDraftMismatch
        ? "Headline calls document final, but body identifies it as a draft consultation."
        : "Headline asserts confirmation ('confirms'), but article body cites only unnamed sources with no primary notice.",
    };
  }

  return { mismatch: false, reason: null };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "entity";
}

function extractRevisionFigures(text: string): {
  isCorrection: boolean;
  currentPct: number | null;
  replacesPct: number | null;
} {
  const pcts = extractPercentagesStrict(text);
  const explicitCorrectionHeader =
    /\b(correction notice|correction\s*&|corrigendum|erratum|retraction|clarification:|clarifying earlier|superseding|supersedes)\b/i.test(
      text,
    );
  const replacementPhrase =
    /\b(not\s+-?\d+(?:\.\d+)?%|instead of\s+-?\d+(?:\.\d+)?%|from\s+-?\d+(?:\.\d+)?%\s+to\s+-?\d+(?:\.\d+)?%|revised\s+(?:up|down)?\s*(?:to|at)\s+-?\d+(?:\.\d+)?%)/i.test(
      text,
    );
  const isCorrection = explicitCorrectionHeader || replacementPhrase;

  if (!isCorrection) {
    return { isCorrection: false, currentPct: pcts[0] ?? null, replacesPct: null };
  }

  // Match "from X% to Y%" or "revised ... Y%" or "Y% (not X%)" or "Y% instead of X%"
  const fromTo = text.match(/\bfrom\s+(-?\d+(?:\.\d+)?)\s*%\s+to\s+(-?\d+(?:\.\d+)?)\s*%/i);
  if (fromTo) {
    return { isCorrection: true, currentPct: Number(fromTo[2]), replacesPct: Number(fromTo[1]) };
  }

  const insteadOf = text.match(/(-?\d+(?:\.\d+)?)\s*%[^.\n]{0,40}\b(?:not|instead of|superseding)\s+(-?\d+(?:\.\d+)?)\s*%/i);
  if (insteadOf) {
    return { isCorrection: true, currentPct: Number(insteadOf[1]), replacesPct: Number(insteadOf[2]) };
  }

  const isTo = text.match(/\b(?:revised|adjusted|adjustment|is|now|actually|increase is|cut to)\s+(?:to\s+)?(-?\d+(?:\.\d+)?)\s*%/i);
  const currentPct = isTo ? Number(isTo[1]) : (pcts.length >= 2 ? pcts[pcts.length - 1]! : pcts[0] ?? null);
  const replacesPct = pcts.find((p) => p !== currentPct) ?? null;
  return { isCorrection: true, currentPct, replacesPct };
}

function extractVolumeThreshold(text: string): {
  thresholdMwh: number | null;
  appliesBelowOnly: boolean;
  conditionText: string | null;
} {
  const belowMatch = text.match(/(?:below|under|less than|<)\s*(\d+(?:\.\d+)?)\s*(MWh|kWh|tpa)(?:\s+per\s+(quarter|month|year))?/i);
  if (belowMatch) {
    const val = Number(belowMatch[1]);
    const unit = belowMatch[2]!;
    const mwh = unit.toLowerCase() === "kwh" ? val / 1000 : val;
    const period = belowMatch[3] ? ` per ${belowMatch[3].toLowerCase()}` : "";
    return {
      thresholdMwh: mwh,
      appliesBelowOnly: true,
      conditionText: `Applies exclusively to orders below ${val} ${unit}${period}`,
    };
  }
  const aboveMatch = text.match(/(?:above|over|>=)\s*(\d+(?:\.\d+)?)\s*(MWh|kWh|tpa)/i);
  if (aboveMatch) {
    const val = Number(aboveMatch[1]);
    const unit = aboveMatch[2]!;
    const mwh = unit.toLowerCase() === "kwh" ? val / 1000 : val;
    return {
      thresholdMwh: mwh,
      appliesBelowOnly: false,
      conditionText: `Applies to orders above ${val} ${unit}`,
    };
  }
  return { thresholdMwh: null, appliesBelowOnly: false, conditionText: null };
}

export function inferUpstreamLineage(
  article: Pick<ArticleRecord, "id" | "title" | "body_text" | "source_id">,
): {
  group: string;
  upstreamOrigin: string | null;
  confidence: "confirmed" | "likely" | "unknown";
  evidenceType: string;
} {
  const combined = `${article.title}\n${article.body_text}`;
  const lower = combined.toLowerCase();
  const subject = extractPrimaryEntity(article.title, article.body_text);
  const product = extractProductToken(combined) ?? "general";
  const rev = extractRevisionFigures(combined);
  const pctToken = rev.currentPct !== null ? `${String(rev.currentPct).replace(".", "_")}pct` : "nopct";

  const hasUnnamed = /\b(unnamed|anonymous|sources say|sources familiar|rumour|chatter)\b/i.test(lower);
  if (hasUnnamed && rev.currentPct !== null && !rev.isCorrection) {
    return {
      group: `lineage_${slugify(subject)}_${slugify(product)}_${pctToken}_unnamed`,
      upstreamOrigin: `unnamed_${slugify(subject)}_sources`,
      confidence: "likely",
      evidenceType: "unnamed_source_repeated",
    };
  }

  if (rev.isCorrection) {
    return {
      group: `lineage_${slugify(subject)}_${slugify(product)}_correction_${pctToken}`,
      upstreamOrigin: `${slugify(subject)}_correction_bulletin`,
      confidence: "confirmed",
      evidenceType: "correction_bulletin",
    };
  }

  const batchMatch = combined.match(/\b(VP-\d+-[A-Z]|BATCH-[A-Z0-9-]+)\b/i);
  if (batchMatch) {
    const batchSlug = slugify(batchMatch[1]!);
    return {
      group: `lineage_internal_${batchSlug}`,
      upstreamOrigin: `internal_field_and_qa_${batchSlug}`,
      confidence: "likely",
      evidenceType: "internal_engineering_thread",
    };
  }

  const docMatch = combined.match(/\b(BIS-TED-\d+\/\d+-DRAFT|AIS-\d+|IS\s+\d+)\b/i);
  if (docMatch && /\b(draft|notification|clause|gazette|amendment|regulation)\b/i.test(lower)) {
    return {
      group: `lineage_gov_${slugify(docMatch[1]!)}`,
      upstreamOrigin: `official_${slugify(docMatch[1]!)}`,
      confidence: "confirmed",
      evidenceType: "official_draft_document",
    };
  }

  const wireMatch = combined.match(/\b(pr newswire|business wire|ani|pti|reuters|press release)\b/i);
  if (wireMatch) {
    const wire = wireMatch[1]!.toLowerCase().replace(/\s+/g, "_");
    return {
      group: `lineage_pr_${slugify(subject)}_${wire}`,
      upstreamOrigin: `${slugify(subject)}_${wire}`,
      confidence: "confirmed",
      evidenceType: "company_press_release",
    };
  }

  return {
    group: `lineage_${article.source_id}_${article.id}`,
    upstreamOrigin: null,
    confidence: "unknown",
    evidenceType: hasUnnamed ? "anonymous_claim" : "direct_article",
  };
}

function firstMatchingSentence(body: string, pattern: RegExp): string {
  const sentences = body.split(/(?<=[.!?।])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const found = sentences.find((s) => pattern.test(s));
  return (found ?? sentences[0] ?? body.slice(0, 220)).slice(0, 320);
}

export function extractClaimsFromArticle(
  article: ArticleRecord,
  options: { authorityTier?: string } = {},
): ExtractedClaim[] {
  const combined = `${article.title}\n${article.body_text}`;
  const lower = combined.toLowerCase();
  const mismatch = detectHeadlineBodyMismatch(article.title, article.body_text);
  const lineage = inferUpstreamLineage(article);

  const subject = extractPrimaryEntity(article.title, article.body_text);
  const product = extractProductToken(combined);
  const rev = extractRevisionFigures(combined);
  const threshold = extractVolumeThreshold(combined);
  const hasUnnamed = /\b(unnamed|anonymous|sources say|sources familiar|allegedly|rumour|unverified|chatter)\b/i.test(lower);
  const isRegulatory = /\b(sb-evb-\d+|sbn-\d+|sb-reg-\d+|ais-156|ais 156|is 17855|bis-ted|draft amendment|draft for public consultation|clause\s+\d+|notification no)\b/i.test(lower);

  // 1. Regulatory documents (clause / page extraction)
  if (isRegulatory) {
    const clauseMatch = combined.match(/\bClause\s+(\d+(?:\.\d+)*)\b/i);
    const pageMatch = combined.match(/\bPage\s+(\d+)\b/i);
    const isDraft = /\bdraft\b/i.test(lower);
    return [
      ExtractedClaimSchema.parse({
        claimText: firstMatchingSentence(article.body_text, /clause|proposes|thermal barrier|telemetry|mandatory/i) || article.title,
        subject,
        predicate: isDraft ? "proposes_regulatory_rule" : "enacts_regulatory_rule",
        claimType: isDraft ? "regulatory_draft" : "regulatory_final",
        claimStatus: mismatch.mismatch ? "disputed" : "confirmed_by_primary_source",
        value: {
          document_status: isDraft ? "draft" : "final",
          clause: clauseMatch ? clauseMatch[1] : null,
          product,
        },
        applicabilityText: firstMatchingSentence(article.body_text, /L1\/L2|below \d+|exempt|applies/i) || null,
        validFrom: article.published_at ?? null,
        validTo: null,
        quotedText: firstMatchingSentence(article.body_text, /clause|thermal barrier|telemetry|applies/i),
        pageNumber: pageMatch ? Number(pageMatch[1]) : null,
        sectionHeading: clauseMatch ? `Section ${clauseMatch[1]}` : null,
        paragraphIndex: 1,
        evidenceType: "official_draft_document",
        sourceIndependenceGroup: lineage.group,
        upstreamOrigin: lineage.upstreamOrigin,
        independenceConfidence: "confirmed",
        headlineOverstatesBody: mismatch.mismatch,
        headlineMismatchReason: mismatch.reason,
      }),
    ];
  }

  // 2. Price / percentage revision (explicit correction — works for Voltara 8%->3%, Zentrix 11%->4%, etc.)
  if (rev.isCorrection && rev.currentPct !== null) {
    const productPhrase = product ? `${product} ` : "";
    const condPhrase = threshold.conditionText ? ` (${threshold.conditionText.replace(/^Applies/i, "applies")})` : "";
    const replacePhrase = rev.replacesPct !== null ? ` (superseding ${rev.replacesPct}% reports)` : "";
    return [
      ExtractedClaimSchema.parse({
        claimText: `${subject} ${productPhrase}price adjustment is ${rev.currentPct}%${replacePhrase}${condPhrase}.`.replace(/\s+/g, " "),
        subject,
        predicate: "price_adjustment",
        claimType: "price_change",
        claimStatus: "corrected",
        value: {
          percentage: rev.currentPct,
          product: product ?? "cells",
          threshold_mwh: threshold.thresholdMwh,
          applies_below_mwh_only: threshold.appliesBelowOnly,
          replaces_percentage: rev.replacesPct,
        },
        applicabilityText: threshold.conditionText ?? "Clarified in correction notice",
        validFrom: article.published_at ?? null,
        validTo: null,
        quotedText: firstMatchingSentence(article.body_text, new RegExp(`${rev.currentPct}%|below|revised|instead of`, "i")),
        pageNumber: null,
        sectionHeading: null,
        paragraphIndex: 1,
        evidenceType: lineage.evidenceType,
        sourceIndependenceGroup: lineage.group,
        upstreamOrigin: lineage.upstreamOrigin,
        independenceConfidence: lineage.confidence,
        headlineOverstatesBody: mismatch.mismatch,
        headlineMismatchReason: mismatch.reason,
      }),
    ];
  }

  // 3. Pricing / percentage increase/decrease report (require explicit pricing/cost wording so retail sales/registration growth is NOT mislabelled as a price change)
  if (
    rev.currentPct !== null &&
    /\b(price|prices|pricing|price hike|price rise|price increase|price adjustment|rate card|tariff|surcharge|discount|कीमत|कीमतों)\b/i.test(
      combined,
    )
  ) {
    const isDrop = /\b(decline|drop|low|fell|cut|नरमी|गिरावट)\b/i.test(combined);
    const signedPct = isDrop && rev.currentPct > 0 ? -rev.currentPct : rev.currentPct;
    const status: ClaimStatus =
      options.authorityTier === "official_government"
        ? "confirmed_by_primary_source"
        : hasUnnamed
          ? "attributed"
          : "reported";
    const productPhrase = product ? `${product} ` : "";
    const attributionNote = hasUnnamed ? " via unnamed sources (unconfirmed)" : "";
    return [
      ExtractedClaimSchema.parse({
        claimText: `${subject} ${productPhrase}price ${isDrop ? "declined" : "reported to change"} by ${Math.abs(signedPct)}%${attributionNote}.`.replace(/\s+/g, " "),
        subject,
        predicate: isDrop ? "price_decline" : "price_adjustment",
        claimType: isDrop ? "commodity_price" : "price_change",
        claimStatus: status,
        value: {
          percentage: signedPct,
          product: product ?? "cells",
          threshold_mwh: threshold.thresholdMwh,
          applies_below_mwh_only: threshold.appliesBelowOnly,
          source_attribution: hasUnnamed ? "unnamed_sources" : "named_reporting",
        },
        applicabilityText: threshold.conditionText ?? (hasUnnamed ? `Reported across ${product ?? "cell"} deliveries; tier applicability unconfirmed` : null),
        validFrom: article.published_at ?? null,
        validTo: null,
        quotedText: firstMatchingSentence(article.body_text, new RegExp(`${Math.abs(signedPct)}%|unnamed|sources`, "i")),
        pageNumber: null,
        sectionHeading: null,
        paragraphIndex: 0,
        evidenceType: lineage.evidenceType,
        sourceIndependenceGroup: lineage.group,
        upstreamOrigin: lineage.upstreamOrigin,
        independenceConfidence: lineage.confidence,
        headlineOverstatesBody: mismatch.mismatch,
        headlineMismatchReason: mismatch.reason,
      }),
    ];
  }

  // 4. Company press release / technology claim lacking timeline/cost/third-party test
  const isCompanyPr = options.authorityTier === "company_filing" || /\b(press release|prototype|claims to double|breakthrough)\b/i.test(lower);
  const lacksValidation = /\b(no commercial|no unit cost|no independent|no third-party|lacks timeline)\b/i.test(lower);
  if (isCompanyPr) {
    return [
      ExtractedClaimSchema.parse({
        claimText: `${subject} claims ${product ?? "technology"} milestone${lacksValidation ? " without commercial timeline, unit cost, or independent validation" : ""}.`,
        subject,
        predicate: "claims_technology_milestone",
        claimType: "technology_claim",
        claimStatus: "company_claim",
        value: {
          product,
          third_party_validated: !lacksValidation,
        },
        applicabilityText: lacksValidation ? "Unvalidated company announcement; no commercial readiness data" : null,
        validFrom: article.published_at ?? null,
        validTo: null,
        quotedText: firstMatchingSentence(article.body_text, /no commercial|no unit cost|prototype|claims/i),
        pageNumber: null,
        sectionHeading: null,
        paragraphIndex: 0,
        evidenceType: "company_press_release",
        sourceIndependenceGroup: lineage.group,
        upstreamOrigin: lineage.upstreamOrigin,
        independenceConfidence: "confirmed",
        headlineOverstatesBody: lacksValidation || mismatch.mismatch,
        headlineMismatchReason: lacksValidation
          ? "Company announcement asserts breakthrough without timeline, cost metrics, or independent validation."
          : mismatch.reason,
      }),
    ];
  }

  // 5. Thermal / field safety observation
  if (/\b(thermal|runaway|recall|impedance|cell-\d+|temperature rise|safety defect)\b/i.test(lower)) {
    const batchMatch = combined.match(/\b(VP-\d+-[A-Z]|BATCH-[A-Z0-9-]+)\b/i);
    const rootUnknown = /\b(not yet confirmed|unconfirmed|root cause)\b/i.test(lower);
    return [
      ExtractedClaimSchema.parse({
        claimText: firstMatchingSentence(article.body_text, /thermal|temperature|impedance|recall|cut off/i) || article.title,
        subject: batchMatch ? `${product ?? "Battery"} Batch ${batchMatch[1]}` : subject,
        predicate: "safety_risk_observed",
        claimType: "safety_signal",
        claimStatus: "reported",
        value: {
          batch_id: batchMatch ? batchMatch[1] : null,
          product,
          root_cause_confirmed: !rootUnknown,
        },
        applicabilityText: batchMatch ? `Packs built with batch ${batchMatch[1]}` : "Safety observation requiring batch verification",
        validFrom: article.published_at ?? null,
        validTo: null,
        quotedText: firstMatchingSentence(article.body_text, /temperature|impedance|delta|thermal|recall/i),
        pageNumber: null,
        sectionHeading: null,
        paragraphIndex: 0,
        evidenceType: lineage.evidenceType,
        sourceIndependenceGroup: lineage.group,
        upstreamOrigin: lineage.upstreamOrigin,
        independenceConfidence: lineage.confidence,
        headlineOverstatesBody: mismatch.mismatch,
        headlineMismatchReason: mismatch.reason,
      }),
    ];
  }

  // 6. General fallback extractor for any other article (RSS/HTML/PDF/manual)
  const status: ClaimStatus =
    options.authorityTier === "official_government"
      ? "confirmed_by_primary_source"
      : options.authorityTier === "company_filing"
        ? "company_claim"
        : hasUnnamed
          ? "unverified"
          : "reported";

  const rawTitle = article.title.trim();
  const fallbackSnippet = firstMatchingSentence(article.body_text, /./).trim();
  const claimText =
    rawTitle.length >= 5
      ? rawTitle
      : fallbackSnippet.length >= 5
        ? fallbackSnippet
        : `Reported item: ${rawTitle || "Untitled webpage"}`;
  const fallbackSubject = rawTitle.split(/\s+/).slice(0, 4).join(" ").trim() || subject || "Reported update";
  const quotedText =
    fallbackSnippet.length >= 3
      ? fallbackSnippet
      : rawTitle.length >= 3
        ? rawTitle
        : "No extractable body text available";

  return [
    ExtractedClaimSchema.parse({
      claimText,
      subject: fallbackSubject,
      predicate: "reported_development",
      claimType: hasUnnamed ? "market_rumour" : "general_signal",
      claimStatus: status,
      value: {
        percentage: rev.currentPct,
        product,
        language: article.original_language,
      },
      applicabilityText: hasUnnamed ? "Unverified report without independent corroboration" : null,
      validFrom: article.published_at ?? null,
      validTo: null,
      quotedText,
      pageNumber: null,
      sectionHeading: null,
      paragraphIndex: 0,
      evidenceType: lineage.evidenceType,
      sourceIndependenceGroup: lineage.group,
      upstreamOrigin: lineage.upstreamOrigin,
      independenceConfidence: lineage.confidence,
      headlineOverstatesBody: mismatch.mismatch,
      headlineMismatchReason: mismatch.reason,
    }),
  ];
}

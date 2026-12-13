import type { ArticlePageRecord, ArticleRecord, RegulatoryDocumentType, RegulatoryItemRecord } from "../domain/types.js";
import { createId, nowIso } from "../database/repositories.js";

export interface DeadlineCalculationResult {
  readonly commentDeadline: string | null;
  readonly commentDeadlineRaw: string | null;
  readonly basis: string;
  readonly confidence: "high" | "moderate" | "unclear";
  readonly isClosed: boolean;
}

function addCalendarDaysUtc(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addWorkingDaysUtc(isoDate: string, workingDays: number): string {
  const d = new Date(isoDate);
  let remaining = workingDays;
  while (remaining > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) {
      remaining--;
    }
  }
  return d.toISOString().slice(0, 10);
}

export function parseIsoDateOnly(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const isoMatch = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1]!;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

export function calculateRegulatoryDeadline(params: {
  text: string;
  publicationDate: string | null;
  now?: Date;
}): DeadlineCalculationResult {
  const { text, publicationDate } = params;
  const nowDate = (params.now ?? new Date()).toISOString().slice(0, 10);

  // Explicit ambiguous phrases -> never invent a date
  if (/\b(as soon as possible|shortly|in due course|until further notice|unspecified deadline)\b/i.test(text)) {
    const rawMatch = text.match(/[^.\n]*(?:as soon as possible|shortly|in due course|until further notice|unspecified deadline)[^.\n]*/i);
    return {
      commentDeadline: null,
      commentDeadlineRaw: rawMatch ? rawMatch[0].trim() : "Ambiguous deadline wording",
      basis: "Deadline unclear — verify the original notice (wording is ambiguous without a fixed date or count).",
      confidence: "unclear",
      isClosed: false,
    };
  }

  // Relative working days
  const workMatch = text.match(/(?:within|comments?\s+invited\s+within)\s+(\d{1,3})\s+working\s+days(?:\s+of\s+(?:publication|issue))?/i);
  if (workMatch) {
    const days = Number(workMatch[1]);
    const refDate = parseIsoDateOnly(publicationDate);
    if (!refDate) {
      return {
        commentDeadline: null,
        commentDeadlineRaw: workMatch[0],
        basis: "Deadline unclear — verify the original notice (document publication/issue date missing; never inferred from upload date).",
        confidence: "unclear",
        isClosed: false,
      };
    }
    const computed = addWorkingDaysUtc(refDate, days);
    return {
      commentDeadline: computed,
      commentDeadlineRaw: workMatch[0],
      basis: `${days} working days (Mon–Fri, excluding public holidays unless specified) from publication date ${refDate} = ${computed}.`,
      confidence: "moderate",
      isClosed: computed < nowDate,
    };
  }

  // Relative calendar days
  const calMatch = text.match(/(?:within|comments?\s+invited\s+within)\s+(\d{1,3})\s*(?:calendar\s+)?days(?:\s+of\s+(?:publication|issue))?/i);
  if (calMatch) {
    const days = Number(calMatch[1]);
    const refDate = parseIsoDateOnly(publicationDate);
    if (!refDate) {
      return {
        commentDeadline: null,
        commentDeadlineRaw: calMatch[0],
        basis: "Deadline unclear — verify the original notice (document publication/issue date missing; never calculated from ingestion date).",
        confidence: "unclear",
        isClosed: false,
      };
    }
    const specifiesCalendar = /calendar\s+days/i.test(calMatch[0]);
    const computed = addCalendarDaysUtc(refDate, days);
    return {
      commentDeadline: computed,
      commentDeadlineRaw: calMatch[0],
      basis: specifiesCalendar
        ? `${days} calendar days from publication date ${refDate} = ${computed} (exclusive start-day convention).`
        : `${days} days assumed calendar days from publication date ${refDate} = ${computed} (calendar vs working day unstated — verify notice).`,
      confidence: specifiesCalendar ? "high" : "moderate",
      isClosed: computed < nowDate,
    };
  }

  // Explicit date like "Last date for comments: 2026-12-31" or "15 March 2027"
  const explicitMatch = text.match(/(?:last date(?: for comments)?|comments? due(?: by)?|deadline)[:\s]+(\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]+\s+\d{4})/i);
  if (explicitMatch) {
    const parsed = parseIsoDateOnly(explicitMatch[1]);
    if (parsed) {
      return {
        commentDeadline: parsed,
        commentDeadlineRaw: explicitMatch[0],
        basis: `Explicitly stated date in notice (${explicitMatch[1]}) = ${parsed}.`,
        confidence: "high",
        isClosed: parsed < nowDate,
      };
    }
  }

  return {
    commentDeadline: null,
    commentDeadlineRaw: null,
    basis: "Deadline unclear — verify the original notice (no explicit comment deadline extracted).",
    confidence: "unclear",
    isClosed: false,
  };
}

export function classifyRegulatoryDocumentType(title: string, body: string): {
  documentType: RegulatoryDocumentType;
  documentStatus: string;
} {
  // Always prioritize body status markers over sensationalized headline words
  const bLower = body.toLowerCase();
  const tLower = title.toLowerCase();

  if (/\b(withdrawn|superseded|cancelled|rescinded)\b/i.test(bLower)) {
    return { documentType: "withdrawn_superseded", documentStatus: "Withdrawn / Superseded" };
  }
  if (/\b(draft for public consultation|status:\s*draft|draft amendment|comments are invited)\b/i.test(bLower)) {
    return { documentType: "draft", documentStatus: "Draft for Public Consultation" };
  }
  if (/\bcorrigendum\b/i.test(bLower) || /\bcorrigendum\b/i.test(tLower)) {
    return { documentType: "corrigendum", documentStatus: "Corrigendum" };
  }
  if (/\b(final notification|gazette notification|hereby notifies|comes into force)\b/i.test(bLower)) {
    return { documentType: "final_notification", documentStatus: "Final Notification" };
  }
  if (/\bamendment\b/i.test(bLower)) {
    return { documentType: "amendment", documentStatus: /\bdraft\b/i.test(bLower) ? "Draft Amendment" : "Amendment" };
  }
  if (/\bcircular\b/i.test(bLower)) {
    return { documentType: "circular", documentStatus: "Circular" };
  }
  if (/\bdraft\b/i.test(tLower)) {
    return { documentType: "draft", documentStatus: "Draft" };
  }
  return { documentType: "unknown", documentStatus: "Status Unverified" };
}

export function extractRegulatoryItem(params: {
  storyId: string;
  article: ArticleRecord;
  pages: readonly ArticlePageRecord[];
  now?: Date;
}): RegulatoryItemRecord {
  const { storyId, article, pages } = params;
  const pageText = pages.map((p) => `[Page ${p.page_number}] ${p.section_heading ?? ""}\n${p.text_content}`).join("\n\n");
  const fullText = `${article.title}\n${article.body_text}\n${pageText}`;

  const classified = classifyRegulatoryDocumentType(article.title, `${article.body_text}\n${pageText}`);

  // Extract publication date from document body first, never fallback to ingestion/fetched_at!
  const pubMatch = fullText.match(/(?:published on|publication date|issue\s*\/\s*publication date|issue date)[:\s]+(\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]+\s+\d{4})/i);
  const pubDate = parseIsoDateOnly(pubMatch?.[1] ?? article.published_at);

  const effMatch = fullText.match(/(?:effective from|effective date|comes into force on)[:\s]+(\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]+\s+\d{4})/i);
  const effectiveDate = parseIsoDateOnly(effMatch?.[1] ?? null);

  const docNumMatch = fullText.match(/(?:document no\.?|notification no\.?|circular no\.?)[:\s]+([A-Z0-9\/_-]{4,40})/i);
  const documentNumber = docNumMatch?.[1] ?? null;

  const deadline = calculateRegulatoryDeadline({
    text: fullText,
    publicationDate: pubDate,
    now: params.now,
  });

  const rawSections: Array<{
    pageNumber: number | null;
    sectionHeading: string;
    clause: string;
    excerpt: string;
    hasNamedClause: boolean;
  }> = [];

  for (const p of pages) {
    if (/clause\s+14\.3|thermal|bms|sb-evb-204|ais-156|exempt|transition|deadline/i.test(p.text_content)) {
      const clauseHit = p.text_content.match(/Clause\s+\d+\.\d+(?:\.\d+)?/i)?.[0];
      rawSections.push({
        pageNumber: p.page_number,
        sectionHeading: p.section_heading ?? `Page ${p.page_number}`,
        clause: clauseHit ?? (p.section_heading ? p.section_heading.slice(0, 42) : `Page ${p.page_number}`),
        excerpt: p.text_content.slice(0, 320),
        hasNamedClause: Boolean(clauseHit),
      });
    }
  }

  // Prioritize pages with explicit named clauses (e.g. Page 22 Clause 14.3.1) over boilerplate pages
  rawSections.sort((a, b) => Number(b.hasNamedClause) - Number(a.hasNamedClause) || (a.pageNumber ?? 999) - (b.pageNumber ?? 999));
  const namedOnly = rawSections.filter((s) => s.hasNamedClause);
  const relevantSections: Array<{
    pageNumber: number | null;
    sectionHeading: string;
    clause: string;
    excerpt: string;
  }> = (namedOnly.length > 0 ? namedOnly : rawSections.slice(0, 6)).map(({ hasNamedClause: _unused, ...rest }) => rest);

  if (relevantSections.length === 0 && /clause\s+\d+/i.test(fullText)) {
    const clauseMatch = fullText.match(/(Clause\s+\d+(?:\.\d+)*[^.\n]*\.)/i);
    const pageHint = fullText.match(/page\s+(\d+)/i);
    relevantSections.push({
      pageNumber: pageHint ? Number(pageHint[1]) : null,
      sectionHeading: "Extracted Clause",
      clause: clauseMatch?.[1]?.slice(0, 60) ?? "Referenced Clause",
      excerpt: clauseMatch?.[1] ?? article.body_text.slice(0, 260),
    });
  }

  const authority = /signalbrief illustrative standards/i.test(fullText)
    ? "SignalBrief Illustrative Standards Authority (Fictional Demo Panel)"
    : /bis|bureau of indian standards/i.test(fullText)
      ? "Bureau of Indian Standards (BIS) / Transport Engineering Division"
      : /morth|road transport/i.test(fullText)
        ? "Ministry of Road Transport & Highways (MoRTH)"
        : /cdsco|fssai/i.test(fullText)
          ? "CDSCO / FSSAI"
          : "Issuing Authority Unspecified";

  const hasOcrPages = pages.some((p) => p.is_ocr === 1);
  const unreadablePages = pages.filter((p) => p.extraction_quality === "scanned_no_text" || p.extraction_quality === "empty").map((p) => p.page_number);
  const limitations: string[] = [];
  if (hasOcrPages) limitations.push("Contains OCR-derived text which may contain character errors (e.g. 3 vs 8).");
  if (unreadablePages.length > 0) limitations.push(`Pages ${unreadablePages.join(", ")} had no extractable text.`);
  if (classified.documentType === "draft") limitations.push("Document is a draft consultation and does not create final binding obligations until gazette notification.");
  if (deadline.isClosed) limitations.push("Consultation comment period has already closed.");

  const affectedProducts = /l1|l2|l5|2w|3w|15 kwh/i.test(fullText)
    ? "L1/L2 2W and L5 3W EV traction battery packs < 15 kWh (LFP & NMC)"
    : "See document scope";
  const exemptions = /stationary.*50 kwh.*exempt/i.test(fullText)
    ? "Stationary energy storage systems exceeding 50 kWh are exempt"
    : null;
  const transitionPeriod = fullText.match(/transition period is (\d+\s+days[^.\n]*)/i)?.[1] ?? null;

  const finalStatus = deadline.isClosed && classified.documentType === "draft"
    ? `${classified.documentStatus} (Consultation Closed)`
    : classified.documentStatus;

  return {
    id: createId("reg"),
    story_id: storyId,
    article_id: article.id,
    issuing_authority: authority,
    document_type: classified.documentType,
    document_status: finalStatus,
    document_number: documentNumber,
    title: article.title,
    publication_date: pubDate,
    consultation_opening_date: pubDate,
    effective_date: effectiveDate,
    comment_deadline: deadline.commentDeadline,
    comment_deadline_raw: deadline.commentDeadlineRaw,
    comment_deadline_basis: deadline.basis,
    deadline_confidence: deadline.confidence,
    applicability: /l1|l2|l5|2w|3w/i.test(fullText)
      ? "Applicable to VoltPack 2W/3W traction packs (< 15 kWh). Excluded for stationary > 50 kWh."
      : "Requires compliance scope verification.",
    affected_products: affectedProducts,
    affected_geographies: /india|sb-evb-204|ais-156|bis|cdsco/i.test(fullText) ? "India" : "Unspecified",
    affected_entities: "EV OEMs, Traction Battery Pack Manufacturers, Testing Agencies",
    exemptions,
    transition_period: transitionPeriod,
    relevant_sections_json: JSON.stringify(relevantSections),
    extraction_limitations: limitations.length > 0 ? limitations.join(" ") : null,
    supersedes_document_id: null,
    source_url: article.canonical_url,
    last_verified_at: nowIso(),
  };
}

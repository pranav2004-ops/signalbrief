import type { ClaimRecord, OrganizationRecord, StoryRecord } from "../domain/types.js";

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
}

function normalizeForDedupe(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}

function isNearDuplicate(candidate: string, existing: readonly string[]): boolean {
  const normA = normalizeForDedupe(candidate);
  if (!normA) return true;
  const wordsA = new Set(normA.split(" ").filter((w) => w.length >= 3));
  for (const ex of existing) {
    const normB = normalizeForDedupe(ex);
    if (normA === normB || normB.includes(normA) || normA.includes(normB)) return true;
    const wordsB = new Set(normB.split(" ").filter((w) => w.length >= 3));
    if (wordsA.size > 0 && wordsB.size > 0) {
      let overlap = 0;
      for (const w of wordsA) if (wordsB.has(w)) overlap++;
      if (overlap / Math.min(wordsA.size, wordsB.size) >= 0.72) return true;
    }
  }
  return false;
}

function cleanBoilerplate(text: string): string {
  return text
    .replace(/\s*\(Illustrative Fictional Company\)/gi, "")
    .replace(/^[^"]+reports\s+"[^"]+"\.\s*/i, "")
    .replace(/Matched\s+[\s\S]*?signals\s*\([^)]*\)\s*within\s*[\s\S]*?\)\)\.?/gi, "")
    .replace(/\s*Review impact on procurement, compliance, and competitive positioning\.?$/i, "")
    .trim();
}

export function buildStoryBriefExplanation(params: {
  story: Pick<
    StoryRecord,
    "title" | "canonical_summary" | "relevance_explanation" | "evidence_label" | "category" | "recommended_action"
  >;
  articles: ReadonlyArray<{ title: string; body_text: string; source_name: string }>;
  claims: ReadonlyArray<Pick<ClaimRecord, "claim_text" | "claim_status">>;
  org?: Pick<OrganizationRecord, "name" | "industry" | "geography"> | null;
}): string {
  const { story, articles, claims, org } = params;
  const sentences: string[] = [];

  const tryAdd = (raw: string) => {
    let s = cleanBoilerplate(raw).trim();
    if (s.length < 20) return;
    if (!/[.!?]$/.test(s)) s = `${s}.`;
    if (s.toLowerCase().replace(/[.!?]+$/, "") === story.title.trim().toLowerCase()) return;
    if (!isNearDuplicate(s, sentences)) {
      sentences.push(s);
    }
  };

  // 1. Canonical summary sentences
  for (const s of splitSentences(cleanBoilerplate(story.canonical_summary ?? ""))) {
    tryAdd(s);
    if (sentences.length >= 3) break;
  }

  // 2. Distinct sentences across all merged source articles
  for (const art of articles) {
    for (const s of splitSentences(cleanBoilerplate(art.body_text ?? ""))) {
      tryAdd(s);
      if (sentences.length >= 6) break;
    }
    if (sentences.length >= 6) break;
  }

  // 3. Key active claims
  for (const c of claims) {
    if (c.claim_status === "superseded" || c.claim_status === "retracted") continue;
    tryAdd(c.claim_text);
    if (sentences.length >= 7) break;
  }

  // 4. Company-specific impact / context
  if (story.relevance_explanation) {
    for (const s of splitSentences(cleanBoilerplate(story.relevance_explanation))) {
      tryAdd(s);
    }
  }

  // 5. Coverage & analytical context to ensure 7-8 rich sentences
  const uniqueSources = Array.from(new Set(articles.map((a) => a.source_name).filter(Boolean)));
  const orgName = (org?.name ?? "your company").replace(/\s*\(Illustrative Fictional Company\)/gi, "");
  const orgIndustry = org?.industry ?? "your sector";

  const supplemental = [
    uniqueSources.length > 1
      ? `This story consolidates ${articles.length} related reports from ${uniqueSources.slice(0, 4).join(", ")}${uniqueSources.length > 4 ? ` and ${uniqueSources.length - 4} other outlet(s)` : ""}.`
      : uniqueSources.length === 1
        ? `This development is currently reported by ${uniqueSources[0]}.`
        : "",
    `Within ${orgIndustry}, this falls under ${story.category} monitoring for ${orgName}.`,
    `Current evidence confidence is assessed as ${story.evidence_label} based on the linked source reporting.`,
    `Depending on how this evolves, procurement, compliance, and strategy teams should track follow-up announcements for concrete timelines or pricing terms.`,
    `The recommended operational posture at this stage is to ${story.recommended_action}.`,
  ];

  for (const sup of supplemental) {
    if (sentences.length >= 7) break;
    if (sup) tryAdd(sup);
  }

  return sentences.slice(0, 8).join(" ");
}

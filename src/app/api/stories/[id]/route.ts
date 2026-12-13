import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { getOrganization, getStoryDetail } from "@server/database/repositories";
import { detectHeadlineBodyMismatch } from "@server/claims/extractor";
import { buildStoryBriefExplanation } from "@server/briefing/explanation";
import { calculateBusinessRelevance } from "@server/ranking/scorer";
import type { EvidenceLabel } from "@server/domain/types";

export const runtime = "nodejs";

function getEvidenceGradingReason(label: string, articleCount: number, lineageCount: number, hasMismatch: boolean): string {
  if (label === "High") {
    return "High confidence: backed by an official primary document or >= 2 independent named source lineages without overstatement.";
  }
  if (label === "Moderate") {
    return `Moderate confidence: backed by ${lineageCount} independent source lineage(s) across ${articleCount} article(s) (e.g., trade bulletin or named reporting), with some primary verification gaps open.`;
  }
  if (label === "Disputed") {
    return "Disputed confidence: primary or independent sources report conflicting claims or figures that are not yet reconciled.";
  }
  if (label === "Low") {
    return `Low confidence: ${articleCount} report(s) collapse to ${lineageCount} underlying lineage(s)${hasMismatch ? ", and a headline/body overstatement was detected" : ""}; lacks independent corroboration or primary filing.`;
  }
  return "Unverified: single unconfirmed rumour, anonymous social chatter, or unsupported claim with zero independent corroboration.";
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const db = getInitializedDb();
  const detail = getStoryDetail(db, id);
  if (!detail) {
    return NextResponse.json({ error: "Story not found" }, { status: 404 });
  }

  const headlineMismatches = detail.articles
    .map((a) => ({
      articleId: a.id,
      title: a.title,
      ...detectHeadlineBodyMismatch(a.title, a.body_text),
    }))
    .filter((m) => m.mismatch);

  const org = getOrganization(db, detail.story.organization_id);
  const briefExplanation = buildStoryBriefExplanation({
    story: detail.story,
    articles: detail.articles,
    claims: detail.claims,
    org,
  });

  const storyText = [
    detail.story.title,
    detail.story.canonical_summary,
    ...detail.articles.map((a) => `${a.title}\n${a.body_text}\n${a.translated_summary ?? ""}`),
  ].join("\n");

  const relevance = org
    ? calculateBusinessRelevance({
        org,
        storyText,
        category: detail.story.category,
        claims: detail.claims,
        evidenceLabel: detail.story.evidence_label as EvidenceLabel,
      })
    : null;

  return NextResponse.json({
    ...detail,
    briefExplanation,
    headlineMismatches,
    relevanceBreakdown: JSON.parse(detail.story.relevance_breakdown_json || "{}"),
    missingEvidence: JSON.parse(detail.story.missing_evidence_json || "[]"),
    evidenceGradingReason: getEvidenceGradingReason(
      detail.story.evidence_label,
      detail.articles.length,
      detail.independenceGroupCount,
      headlineMismatches.length > 0,
    ),
    decisionStructure: relevance?.decisionStructure ?? {
      facts: [detail.story.canonical_summary],
      implications: [detail.story.relevance_explanation],
      recommendation: detail.story.recommended_action,
      assumptions: [],
      unknowns: JSON.parse(detail.story.missing_evidence_json || "[]"),
    },
  });
}

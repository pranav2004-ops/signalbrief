import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { getStoryDetail } from "@server/database/repositories";
import { detectHeadlineBodyMismatch } from "@server/claims/extractor";

export const runtime = "nodejs";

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

  return NextResponse.json({
    ...detail,
    headlineMismatches,
    relevanceBreakdown: JSON.parse(detail.story.relevance_breakdown_json || "{}"),
    missingEvidence: JSON.parse(detail.story.missing_evidence_json || "[]"),
  });
}

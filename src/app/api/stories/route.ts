import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { getStoryDetail, listArticlesByOrg, listStories } from "@server/database/repositories";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const category = url.searchParams.get("category")?.trim();
  const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const db = getInitializedDb();

  const stories = listStories(db, orgId)
    .filter((s) => (!category || category === "all" ? true : s.category === category))
    .map((s) => {
      const detail = getStoryDetail(db, s.id);
      return {
        ...s,
        relevanceBreakdown: JSON.parse(s.relevance_breakdown_json || "{}"),
        missingEvidence: JSON.parse(s.missing_evidence_json || "[]"),
        articleCount: detail?.articles.length ?? 0,
        independentSourceCount: detail?.independenceGroupCount ?? 0,
        correctionCount: detail?.corrections.length ?? 0,
        activeClaims: detail?.claims.filter((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted") ?? [],
        supersededClaims: detail?.claims.filter((c) => c.claim_status === "superseded" || c.claim_status === "retracted") ?? [],
        articles: detail?.articles ?? [],
      };
    })
    .filter((s) => {
      if (!q) return true;
      return `${s.title} ${s.canonical_summary} ${s.relevance_explanation} ${s.activeClaims.map((c) => c.claim_text).join(" ")}`
        .toLowerCase()
        .includes(q);
    });

  const articles = listArticlesByOrg(db, orgId);
  return NextResponse.json({ stories, articles });
}

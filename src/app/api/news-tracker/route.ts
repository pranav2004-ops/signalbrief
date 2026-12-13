import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { ensureNewsTrackerSchedulerStarted } from "@server/news/scheduler";
import {
  ensureNewsTrackerSources,
  runNewsTracker,
} from "@server/news/tracker";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();
  const feeds = ensureNewsTrackerSources(db, orgId);
  const scheduler = ensureNewsTrackerSchedulerStarted(orgId);

  const recentStories = db
    .prepare(
      `SELECT st.id, st.title, st.canonical_summary, st.category, st.relevance_score,
              st.relevance_explanation, st.evidence_label, st.recommended_action,
              st.last_updated_at, a.original_url, a.body_text, s.name AS source_name
       FROM stories st
       JOIN story_articles sa ON sa.story_id = st.id
       JOIN articles a ON a.id = sa.article_id
       JOIN sources s ON s.id = a.source_id
       WHERE st.organization_id = ? AND s.id LIKE 'src_nt_%'
       GROUP BY st.id
       ORDER BY st.relevance_score DESC, st.last_updated_at DESC
       LIMIT 30`,
    )
    .all(orgId) as Array<Record<string, unknown>>;

  return NextResponse.json({
    organizationId: orgId,
    feeds,
    recentStories,
    scheduler,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      organizationId?: string;
      scope?: "all" | "national" | "international";
      query?: string;
      minRelevance?: number;
    };

    const db = getInitializedDb();
    const orgId = body.organizationId ?? resolveOrgId(null);
    const result = await runNewsTracker(db, {
      organizationId: orgId,
      scope: body.scope ?? "all",
      query: body.query,
      minRelevance: body.minRelevance ?? 30,
    });

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

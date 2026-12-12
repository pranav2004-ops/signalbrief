import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import {
  getOrganization,
  listArticlesByOrg,
  listBriefings,
  listOrganizations,
  listRegulatoryItems,
  listSources,
  listStories,
} from "@server/database/repositories";
import { loadLlmConfig, summarizeLlmConfigSafe } from "@server/llm/config";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();

  const org = getOrganization(db, orgId) ?? listOrganizations(db)[0] ?? null;
  const activeOrgId = org?.id ?? orgId;
  const organizations = listOrganizations(db);
  const stories = listStories(db, activeOrgId);
  const articles = listArticlesByOrg(db, activeOrgId);
  const sources = listSources(db, activeOrgId);
  const regItems = listRegulatoryItems(db, activeOrgId);
  const briefings = listBriefings(db, activeOrgId);

  const corrections = db
    .prepare(
      `SELECT c.*, s.title AS story_title
       FROM corrections c
       JOIN stories s ON s.id = c.story_id
       WHERE s.organization_id = ?
       ORDER BY c.detected_at DESC`,
    )
    .all(activeOrgId) as Array<Record<string, unknown>>;

  const recentEvents = db
    .prepare(
      `SELECT se.*, s.title AS story_title
       FROM story_events se
       JOIN stories s ON s.id = se.story_id
       WHERE s.organization_id = ?
       ORDER BY se.occurred_at DESC
       LIMIT 12`,
    )
    .all(activeOrgId) as Array<Record<string, unknown>>;

  const watchlist = db
    .prepare(
      `SELECT w.*, s.evidence_label, s.relevance_score, s.status AS story_status
       FROM watchlist w
       LEFT JOIN stories s ON s.id = w.story_id
       WHERE w.organization_id = ?
       ORDER BY w.created_at DESC`,
    )
    .all(activeOrgId) as Array<Record<string, unknown>>;

  const outbox = db
    .prepare("SELECT * FROM notification_outbox WHERE organization_id = ? ORDER BY created_at DESC LIMIT 10")
    .all(activeOrgId) as Array<Record<string, unknown>>;

  const lastRun = db
    .prepare("SELECT * FROM ingestion_runs WHERE organization_id = ? ORDER BY started_at DESC LIMIT 1")
    .get(activeOrgId) as Record<string, unknown> | undefined;

  const topicMap = new Map<string, number>();
  for (const s of stories) {
    topicMap.set(s.category, (topicMap.get(s.category) ?? 0) + 1);
  }
  const topicDistribution = Array.from(topicMap.entries()).map(([category, count]) => ({ category, count }));

  const llmConfig = summarizeLlmConfigSafe(loadLlmConfig());

  return NextResponse.json({
    org,
    organizations,
    llmConfig,
    counts: {
      articles: articles.length,
      stories: stories.length,
      highPriority: stories.filter((s) => s.relevance_score >= 70 || s.safety_watch === 1).length,
      corrections: corrections.length,
      regulatoryItems: regItems.length,
      sourcesTotal: sources.length,
      sourcesHealthy: sources.filter((s) => s.enabled === 1 && s.consecutive_failures === 0 && s.status_mode !== "unavailable").length,
      sourcesFailing: sources.filter((s) => s.consecutive_failures > 0 || s.status_mode === "unavailable").length,
      watchlist: watchlist.length,
    },
    priorityStories: stories.slice(0, 6),
    corrections,
    regulatoryItems: regItems,
    recentEvents,
    watchlist,
    outbox,
    latestBriefing: briefings[0] ?? null,
    lastRun: lastRun ?? null,
    topicDistribution,
  });
}

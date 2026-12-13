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
import { ensureNewsTrackerSchedulerStarted } from "@server/news/scheduler";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();

  const org = getOrganization(db, orgId) ?? listOrganizations(db)[0] ?? null;
  const activeOrgId = org?.id ?? orgId;
  ensureNewsTrackerSchedulerStarted(activeOrgId);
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

  const recentEventsRaw = db
    .prepare(
      `SELECT se.id,
              se.story_id,
              se.event_type,
              se.title,
              se.description,
              MAX(se.occurred_at) AS occurred_at,
              s.title AS story_title,
              s.category AS story_category,
              s.relevance_score,
              s.canonical_summary,
              COUNT(*) AS event_count
       FROM story_events se
       JOIN stories s ON s.id = se.story_id
       WHERE s.organization_id = ?
         AND s.is_demo_data = 0
         AND s.relevance_score >= 65
       GROUP BY se.story_id
       ORDER BY occurred_at DESC
       LIMIT 8`,
    )
    .all(activeOrgId) as Array<{
    id: string;
    story_id: string;
    event_type: string;
    title: string;
    description: string;
    occurred_at: string;
    story_title: string;
    story_category: string;
    relevance_score: number;
    canonical_summary: string;
    event_count: number;
  }>;

  const recentEvents = recentEventsRaw.map((ev) => {
    const titleLower = (ev.story_title ?? "").trim().toLowerCase();
    const desc = (ev.description ?? "").trim();
    const isDupTitle = !desc || desc.toLowerCase() === titleLower;
    const cleanSummary =
      ev.event_count > 1
        ? `${ev.event_count} updates tracked — latest: ${isDupTitle ? ev.title : desc}`
        : isDupTitle
          ? ev.title
          : `${ev.title}: ${desc}`;
    return {
      ...ev,
      description: cleanSummary,
    };
  });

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

  const priorityStories = stories.slice(0, 6).map((s) => {
    const titleLower = s.title.trim().toLowerCase();
    const rawSummary = (s.canonical_summary ?? "").trim();
    let briefSummary = rawSummary;

    if (!briefSummary || briefSummary.toLowerCase() === titleLower) {
      const art = db
        .prepare(
          `SELECT a.body_text FROM articles a
           JOIN story_articles sa ON sa.article_id = a.id
           WHERE sa.story_id = ? LIMIT 1`,
        )
        .get(s.id) as unknown as { body_text?: string } | undefined;
      const body = (art?.body_text ?? "").replace(/\s+/g, " ").trim();
      const sentences = body
        .split(/(?<=[.!?])\s+/)
        .map((x) => x.trim())
        .filter((x) => x.length >= 20 && x.toLowerCase() !== titleLower);
      briefSummary =
        sentences.slice(0, 2).join(" ") ||
        body.slice(0, 220) ||
        `${s.title} — tracked for ${org?.industry ?? "your company"}.`;
    }

    return {
      ...s,
      brief_summary: briefSummary,
    };
  });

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
    priorityStories,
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

import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { createId, listSources, nowIso, upsertSource } from "@server/database/repositories";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();
  const sources = listSources(db, orgId);
  const fetchLogs = db
    .prepare("SELECT * FROM source_fetch_logs ORDER BY fetched_at DESC LIMIT 50")
    .all() as Array<Record<string, unknown>>;
  return NextResponse.json({ sources, fetchLogs });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    organizationId?: string;
    name: string;
    sourceType: string;
    url: string;
    feedUrl?: string;
    language?: string;
    sourceCategory?: string;
    authorityTier?: string;
    pollIntervalMinutes?: number;
  };

  if (!body.name || !body.url) {
    return NextResponse.json({ error: "name and url are required" }, { status: 400 });
  }

  const db = getInitializedDb();
  const ts = nowIso();
  const created = upsertSource(db, {
    id: createId("src"),
    organization_id: body.organizationId ?? resolveOrgId(null),
    name: body.name.trim(),
    source_type: body.sourceType || "rss",
    url: body.url.trim(),
    feed_url: body.feedUrl?.trim() || (body.sourceType === "rss" ? body.url.trim() : null),
    language: body.language || "en",
    source_category: body.sourceCategory || "trade",
    authority_tier: body.authorityTier || "specialist_trade",
    enabled: 1,
    poll_interval_minutes: Number(body.pollIntervalMinutes) || 30,
    etag: null,
    last_modified: null,
    last_cursor: null,
    last_attempt_at: null,
    last_success_at: null,
    last_new_item_at: null,
    last_error: null,
    consecutive_failures: 0,
    status_mode: "configured",
    is_demo_data: 0,
    created_at: ts,
    updated_at: ts,
  });

  return NextResponse.json({ ok: true, source: created });
}

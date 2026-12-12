import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { listBriefings } from "@server/database/repositories";
import { generateMorningBriefing } from "@server/briefing/generator";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();
  const briefings = listBriefings(db, orgId).map((b) => ({
    ...b,
    content: JSON.parse(b.content_json),
  }));
  return NextResponse.json({ briefings });
}

export async function POST(request: Request) {
  let orgId = resolveOrgId(null);
  let amendmentNote: string | undefined;
  try {
    const body = (await request.json()) as { orgId?: string; amendmentNote?: string };
    if (body.orgId) orgId = body.orgId;
    amendmentNote = body.amendmentNote;
  } catch {
    // ignore empty body
  }
  const db = getInitializedDb();
  const created = generateMorningBriefing(db, orgId, { amendmentNote });
  return NextResponse.json({
    ok: true,
    briefing: { ...created, content: JSON.parse(created.content_json) },
  });
}

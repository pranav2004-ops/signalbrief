import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { listBriefings, listRegulatoryItems } from "@server/database/repositories";
import { generateMorningBriefing, type BriefingContent } from "@server/briefing/generator";
import { formatTelegramDigest } from "@server/schedules/runner";

export const runtime = "nodejs";

function buildRegMetadataMap(db: ReturnType<typeof getInitializedDb>, orgId: string) {
  const regs = listRegulatoryItems(db, orgId);
  const regMeta = new Map<string, { deadline: string | null; pageRef: string }>();
  for (const r of regs) {
    let pageRef = "p.?";
    try {
      const secs = JSON.parse(r.relevant_sections_json) as Array<{ pageNumber?: number | null }>;
      const pref = secs.find((s) => s.pageNumber === 22) ?? secs.find((s) => typeof s.pageNumber === "number");
      if (pref?.pageNumber) pageRef = `p.${pref.pageNumber}`;
    } catch {
      pageRef = "p.?";
    }
    regMeta.set(r.story_id, { deadline: r.comment_deadline, pageRef });
  }
  return regMeta;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();
  const regMeta = buildRegMetadataMap(db, orgId);
  const briefings = listBriefings(db, orgId).map((b) => {
    const content = JSON.parse(b.content_json) as BriefingContent;
    const hindiDigest = formatTelegramDigest({
      scheduleId: "brief",
      content,
      version: b.version,
      forwardedAlerts: [],
      evidenceTransitions: [],
      regMetadataByStoryId: regMeta,
      language: "hi",
    });
    return {
      ...b,
      content,
      hindiDigest,
    };
  });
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

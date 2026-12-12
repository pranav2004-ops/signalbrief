import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { generateMorningBriefing } from "@server/briefing/generator";
import { appendAuditLog } from "@server/database/repositories";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json()) as { scheduleId?: string; organizationId?: string };
  const scheduleId = body.scheduleId || "morning-briefing";
  const orgId = body.organizationId ?? resolveOrgId(null);
  const origin = new URL(request.url).origin;

  // Attempt to dispatch via eve's dev schedule route first
  try {
    const res = await fetch(`${origin}/eve/v1/dev/schedules/${encodeURIComponent(scheduleId)}`, {
      method: "POST",
    });
    if (res.ok) {
      const payload = await res.json();
      return NextResponse.json({ ok: true, dispatchedVia: "eve_dev_schedule", ...payload });
    }
  } catch {
    // Fall through to direct deterministic briefing execution when eve dev schedule route is unavailable (e.g. production build)
  }

  const db = getInitializedDb();
  const briefing = generateMorningBriefing(db, orgId, {
    amendmentNote: `Manual schedule run (${scheduleId})`,
  });
  appendAuditLog(db, {
    actor: "schedule:manual",
    event_type: "schedule_executed",
    entity_type: "briefing",
    entity_id: briefing.id,
    details: { scheduleId },
  });
  return NextResponse.json({
    ok: true,
    dispatchedVia: "local_schedule_runner",
    scheduleId,
    briefingId: briefing.id,
    version: briefing.version,
  });
}

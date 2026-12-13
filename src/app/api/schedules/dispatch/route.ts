import { NextResponse } from "next/server";
import { resolveOrgId } from "@/lib/server-db";
import { executeScheduledCycle } from "@server/schedules/runner";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { scheduleId?: string; organizationId?: string };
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
    // Fall through to direct schedule handler execution when eve dev schedule route is unavailable (e.g. production build)
  }

  const summary = await executeScheduledCycle({ scheduleId, organizationId: orgId });

  return NextResponse.json({
    ok: true,
    dispatchedVia: "local_schedule_runner",
    scheduleId,
    briefingId: summary.briefingId,
    version: summary.briefingVersion,
    summary,
  });
}

import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { getSource, nowIso } from "@server/database/repositories";

export const runtime = "nodejs";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json()) as {
    enabled?: boolean;
    poll_interval_minutes?: number;
    name?: string;
  };
  const db = getInitializedDb();
  const existing = getSource(db, id);
  if (!existing) return NextResponse.json({ error: "Source not found" }, { status: 404 });

  db.prepare(
    `UPDATE sources
     SET enabled = COALESCE(?, enabled),
         poll_interval_minutes = COALESCE(?, poll_interval_minutes),
         name = COALESCE(?, name),
         updated_at = ?
     WHERE id = ?`,
  ).run(
    body.enabled === undefined ? null : body.enabled ? 1 : 0,
    body.poll_interval_minutes ?? null,
    body.name ?? null,
    nowIso(),
    id,
  );

  return NextResponse.json({ ok: true, source: getSource(db, id) });
}

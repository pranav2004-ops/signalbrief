import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { appendAuditLog, createId, nowIso } from "@server/database/repositories";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();
  const items = db
    .prepare("SELECT * FROM notification_outbox WHERE organization_id = ? ORDER BY created_at DESC LIMIT 20")
    .all(orgId);
  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    action: "create_draft" | "approve" | "reject";
    outboxId?: string;
    organizationId?: string;
    storyId?: string;
    briefingId?: string;
    channel?: string;
    recipient?: string;
    subject?: string;
    messageBody?: string;
  };
  const db = getInitializedDb();
  const ts = nowIso();

  if (body.action === "create_draft") {
    const id = createId("out");
    const orgId = body.organizationId ?? resolveOrgId(null);
    db.prepare(
      `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?, ?)`,
    ).run(
      id,
      orgId,
      body.storyId ?? null,
      body.briefingId ?? null,
      body.channel ?? "email_ceo_digest",
      body.recipient ?? "CEO / Leadership",
      body.subject ?? "SignalBrief Intelligence Update",
      body.messageBody ?? "",
      JSON.stringify({ requiresHumanApproval: true }),
      ts,
      ts,
    );
    return NextResponse.json({ ok: true, id, status: "pending_approval" });
  }

  if (!body.outboxId) return NextResponse.json({ error: "outboxId required" }, { status: 400 });
  const nextStatus = body.action === "approve" ? "approved_local_simulated" : "rejected";
  db.prepare("UPDATE notification_outbox SET status = ?, updated_at = ? WHERE id = ?").run(nextStatus, ts, body.outboxId);
  appendAuditLog(db, {
    actor: "user:ui",
    event_type: `outbox_${nextStatus}`,
    entity_type: "notification_outbox",
    entity_id: body.outboxId,
  });
  return NextResponse.json({ ok: true, id: body.outboxId, status: nextStatus });
}

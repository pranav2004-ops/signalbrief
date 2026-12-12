import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

export default defineTool({
  description:
    "Request explicit human approval before externally sharing or sending any SignalBrief briefing, alert, or CEO/Slack summary. Never sends automatically without human approval.",
  inputSchema: z.object({
    channel: z.enum(["email_ceo_digest", "slack_channel", "telegram_channel", "webhook"]),
    recipient: z.string().min(1),
    subject: z.string().min(3),
    messageBody: z.string().min(10),
    storyIds: z.array(z.string()).default([]),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    outboxId: z.string(),
    status: z.string(),
    note: z.string(),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Approve external SignalBrief share to ${input.recipient} via ${input.channel}?\nSubject: ${input.subject}`,
  },
  async execute({ channel, recipient, subject, messageBody, storyIds, organizationId }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { appendAuditLog, createId, nowIso } = await import("../../server/database/repositories.js");

    const db = getDb();
    const outboxId = createId("out");
    const ts = nowIso();

    db.prepare(
      `INSERT INTO notification_outbox (
         id, organization_id, story_id, briefing_id, channel, recipient, subject, body,
         status, approval_metadata_json, created_at, updated_at
       ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 'approved_local_simulated', ?, ?, ?)`,
    ).run(
      outboxId,
      organizationId,
      storyIds[0] ?? null,
      channel,
      recipient,
      subject,
      messageBody,
      JSON.stringify({ humanApproved: true, storyIds, externalDeliverySimulated: true }),
      ts,
      ts,
    );

    appendAuditLog(db, {
      actor: "user:approved_share",
      event_type: "external_share_approved_recorded",
      entity_type: "notification_outbox",
      entity_id: outboxId,
      details: { channel, recipient, storyIds },
    });

    return {
      ok: true,
      outboxId,
      status: "approved_local_simulated",
      note: `Human approval granted; recorded approved draft in local notification outbox (${channel} -> ${recipient}). External network delivery is disabled in local demo mode.`,
    };
  },
});

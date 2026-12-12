import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Update organization profile preferences, briefing length, ignored topics, or relevance scoring weights.",
  inputSchema: z.object({
    organizationId: z.string().min(1).default("org_voltpack_demo"),
    preferredBriefingLength: z.enum(["concise", "standard", "detailed"]).optional(),
    ignoredTopics: z.array(z.string()).optional(),
    procurementProfile: z.string().optional(),
    weights: z
      .object({
        business_relevance: z.number().min(0).max(100),
        financial_impact: z.number().min(0).max(100),
        urgency: z.number().min(0).max(100),
        strategic_significance: z.number().min(0).max(100),
        safety_compliance: z.number().min(0).max(100),
        novelty: z.number().min(0).max(100),
      })
      .optional(),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    organizationId: z.string(),
    updatedFields: z.array(z.string()),
    error: z.string().optional(),
  }),
  async execute({ organizationId, preferredBriefingLength, ignoredTopics, procurementProfile, weights }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { appendAuditLog, getOrganization, nowIso } = await import("../../server/database/repositories.js");

    const db = getDb();
    const org = getOrganization(db, organizationId);
    if (!org) return { ok: false, organizationId, updatedFields: [], error: "Organization not found" };

    const updatedFields: string[] = [];
    const ts = nowIso();
    if (preferredBriefingLength) {
      db.prepare("UPDATE organizations SET preferred_briefing_length = ?, updated_at = ? WHERE id = ?").run(
        preferredBriefingLength,
        ts,
        organizationId,
      );
      updatedFields.push("preferred_briefing_length");
    }
    if (ignoredTopics) {
      db.prepare("UPDATE organizations SET ignored_topics_json = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(ignoredTopics),
        ts,
        organizationId,
      );
      updatedFields.push("ignored_topics_json");
    }
    if (procurementProfile) {
      db.prepare("UPDATE organizations SET procurement_profile = ?, updated_at = ? WHERE id = ?").run(
        procurementProfile,
        ts,
        organizationId,
      );
      updatedFields.push("procurement_profile");
    }
    if (weights) {
      db.prepare("UPDATE organizations SET relevance_weights_json = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(weights),
        ts,
        organizationId,
      );
      updatedFields.push("relevance_weights_json");
    }

    appendAuditLog(db, {
      actor: "agent:preferences",
      event_type: "preferences_updated",
      entity_type: "organization",
      entity_id: organizationId,
      details: { updatedFields },
    });

    return { ok: true, organizationId, updatedFields };
  },
});

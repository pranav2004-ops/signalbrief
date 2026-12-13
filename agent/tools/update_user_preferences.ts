import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Update organization profile preferences, briefing length, ignored topics, plain-language topic feedback (e.g. 'stop showing me solid-state announcements'), or relevance scoring weights. Call ONLY when the user wants to change future filter settings, NOT for read/list queries like 'What safety signals are tracked?'.",
  inputSchema: z.object({
    organizationId: z.string().min(1).default("org_voltpack_demo"),
    preferredBriefingLength: z.enum(["concise", "standard", "detailed"]).optional(),
    ignoredTopics: z.array(z.string()).optional(),
    plainLanguageFeedback: z.string().optional().describe("Natural-language feedback such as 'stop showing me solid-state announcements'."),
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
    summary: z.string().optional(),
    ignoredTopics: z.array(z.string()).optional(),
    error: z.string().optional(),
  }),
  async execute({ organizationId, preferredBriefingLength, ignoredTopics, plainLanguageFeedback, procurementProfile, weights }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { appendAuditLog, getOrganization, nowIso } = await import("../../server/database/repositories.js");
    const { applyPlainLanguagePreferenceFeedback, rescoreOrganizationStories } = await import("../../server/corrections/engine.js");

    const db = getDb();
    const org = getOrganization(db, organizationId);
    if (!org) return { ok: false, organizationId, updatedFields: [], error: "Organization not found" };

    const updatedFields: string[] = [];
    const ts = nowIso();
    let nlResultSummary: string | undefined;
    let finalIgnoredTopics: string[] | undefined;

    if (plainLanguageFeedback && plainLanguageFeedback.trim().length > 0) {
      const res = applyPlainLanguagePreferenceFeedback(db, {
        organizationId,
        instruction: plainLanguageFeedback,
      });
      updatedFields.push("ignored_topics_json", "story_relevance_scores");
      nlResultSummary = res.summary;
      finalIgnoredTopics = res.ignoredTopics;
    }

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
      rescoreOrganizationStories(db, organizationId);
      updatedFields.push("ignored_topics_json", "story_relevance_scores");
      finalIgnoredTopics = ignoredTopics;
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
      details: { updatedFields, plainLanguageFeedback: plainLanguageFeedback ?? null },
    });

    return {
      ok: true,
      organizationId,
      updatedFields,
      summary: nlResultSummary ?? `Updated ${updatedFields.join(", ")}.`,
      ignoredTopics: finalIgnoredTopics,
    };
  },
});

import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Record user feedback on a story (important, more/less like this, already known, watch, dismiss) and transparently update relevance weights.",
  inputSchema: z.object({
    storyId: z.string().min(1),
    feedbackType: z.enum([
      "more_like_this",
      "less_like_this",
      "irrelevant",
      "important",
      "already_known",
      "watch",
      "dismiss",
    ]),
    reason: z.string().optional(),
    userId: z.string().min(1).default("user_rohan"),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    feedbackId: z.string().optional(),
    changesApplied: z.array(z.string()),
    newRelevanceScore: z.number().optional(),
    error: z.string().optional(),
  }),
  async execute({ storyId, feedbackType, reason, userId, organizationId }) {
    const { getDb } = await import("../../../server/database/connection.js");
    const { applyUserFeedback } = await import("../../../server/corrections/engine.js");

    const db = getDb();
    try {
      const res = applyUserFeedback(db, { userId, organizationId, storyId, feedbackType, reason });
      return { ok: true, ...res };
    } catch (error) {
      return { ok: false, changesApplied: [], error: error instanceof Error ? error.message : String(error) };
    }
  },
});

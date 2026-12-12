import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Retrieve the complete chronological evolution timeline, articles, corrections, and superseded claims for a story.",
  inputSchema: z.object({
    storyId: z.string().min(1),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    storyId: z.string(),
    title: z.string().optional(),
    status: z.string().optional(),
    evidenceLabel: z.string().optional(),
    independenceGroupCount: z.number().optional(),
    events: z.array(
      z.object({
        eventType: z.string(),
        title: z.string(),
        description: z.string(),
        occurredAt: z.string(),
      }),
    ),
    corrections: z.array(
      z.object({
        correctionType: z.string(),
        changeSummary: z.string(),
        detectedAt: z.string(),
      }),
    ),
    articles: z.array(
      z.object({
        articleId: z.string(),
        title: z.string(),
        sourceName: z.string(),
        relationshipType: z.string(),
        canonicalUrl: z.string(),
        originalLanguage: z.string(),
        publishedAt: z.string().nullable(),
      }),
    ),
    error: z.string().optional(),
  }),
  async execute({ storyId }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { getStoryDetail } = await import("../../server/database/repositories.js");

    const db = getDb();
    const detail = getStoryDetail(db, storyId);
    if (!detail) return { ok: false, storyId, events: [], corrections: [], articles: [], error: `Story not found: ${storyId}` };

    return {
      ok: true,
      storyId,
      title: detail.story.title,
      status: detail.story.status,
      evidenceLabel: detail.story.evidence_label,
      independenceGroupCount: detail.independenceGroupCount,
      events: detail.events.map((e) => ({
        eventType: e.event_type,
        title: e.title,
        description: e.description,
        occurredAt: e.occurred_at,
      })),
      corrections: detail.corrections.map((c) => ({
        correctionType: c.correction_type,
        changeSummary: c.change_summary,
        detectedAt: c.detected_at,
      })),
      articles: detail.articles.map((a) => ({
        articleId: a.id,
        title: a.title,
        sourceName: a.source_name,
        relationshipType: a.relationship_type,
        canonicalUrl: a.canonical_url,
        originalLanguage: a.original_language,
        publishedAt: a.published_at,
      })),
    };
  },
});

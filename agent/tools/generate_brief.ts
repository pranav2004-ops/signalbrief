import { defineTool } from "eve/tools";
import { z } from "zod";
import type { BriefingContent } from "../../server/briefing/generator.js";

export default defineTool({
  description:
    "Generate and persist a new Morning Briefing version (in English or Hindi), exposing What I Dropped breakdown, Rupee exposure, and Open Loops.",
  inputSchema: z.object({
    organizationId: z.string().min(1).default("org_voltpack_demo"),
    amendmentNote: z.string().optional(),
    language: z.enum(["en", "hi"]).default("en"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    briefingId: z.string(),
    version: z.number(),
    whatChangedSinceYesterday: z.string(),
    actNowCount: z.number(),
    regulatoryCount: z.number(),
    correctionCount: z.number(),
    monitoringGapsCount: z.number(),
    droppedItems: z.array(z.object({ title: z.string(), reason: z.string(), bucket: z.string() })),
    openLoops: z.array(z.object({ storyId: z.string(), conditionText: z.string(), draftQuestion: z.string().nullable() })),
    formattedBrief: z.string(),
  }),
  async execute({ organizationId, amendmentNote, language }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { generateMorningBriefing } = await import("../../server/briefing/generator.js");
    const { listRegulatoryItems } = await import("../../server/database/repositories.js");
    const { formatTelegramDigest } = await import("../../server/schedules/runner.js");

    const db = getDb();
    const record = generateMorningBriefing(db, organizationId, { amendmentNote });
    const content = JSON.parse(record.content_json) as BriefingContent;
    const regs = listRegulatoryItems(db, organizationId);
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

    const formattedBrief = formatTelegramDigest({
      scheduleId: "brief",
      content,
      version: record.version,
      forwardedAlerts: [],
      evidenceTransitions: [],
      regMetadataByStoryId: regMeta,
      language,
    });

    return {
      ok: true,
      briefingId: record.id,
      version: record.version,
      whatChangedSinceYesterday: content.whatChangedSinceYesterday,
      actNowCount: content.actNow.length,
      regulatoryCount: content.regulatoryWatch.length,
      correctionCount: content.correctionsSinceLastBrief.length,
      monitoringGapsCount: content.monitoringGaps.length,
      droppedItems: content.droppedItems ?? [],
      openLoops: (content.openLoops ?? []).map((l) => ({
        storyId: l.storyId,
        conditionText: l.conditionText,
        draftQuestion: l.draftQuestion,
      })),
      formattedBrief,
    };
  },
});

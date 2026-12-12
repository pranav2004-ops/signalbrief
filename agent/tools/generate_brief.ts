import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Generate and persist a new Morning Briefing version for the organization, preserving earlier briefing versions.",
  inputSchema: z.object({
    organizationId: z.string().min(1).default("org_voltpack_demo"),
    amendmentNote: z.string().optional(),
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
  }),
  async execute({ organizationId, amendmentNote }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { generateMorningBriefing } = await import("../../server/briefing/generator.js");

    const db = getDb();
    const record = generateMorningBriefing(db, organizationId, { amendmentNote });
    const content = JSON.parse(record.content_json) as {
      whatChangedSinceYesterday: string;
      actNow: unknown[];
      regulatoryWatch: unknown[];
      correctionsSinceLastBrief: unknown[];
      monitoringGaps: unknown[];
    };

    return {
      ok: true,
      briefingId: record.id,
      version: record.version,
      whatChangedSinceYesterday: content.whatChangedSinceYesterday,
      actNowCount: content.actNow.length,
      regulatoryCount: content.regulatoryWatch.length,
      correctionCount: content.correctionsSinceLastBrief.length,
      monitoringGapsCount: content.monitoringGaps.length,
    };
  },
});

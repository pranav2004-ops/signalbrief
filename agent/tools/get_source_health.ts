import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Inspect configured sources, recent fetch failures, stale sources, and visible monitoring gaps for the organization.",
  inputSchema: z.object({
    organizationId: z.string().min(1).default("org_voltpack_demo"),
    onlyFailuresOrGaps: z.boolean().default(false),
  }),
  outputSchema: z.object({
    totalSources: z.number(),
    healthyCount: z.number(),
    failingOrUnavailableCount: z.number(),
    gaps: z.array(
      z.object({
        sourceId: z.string(),
        name: z.string(),
        sourceType: z.string(),
        statusMode: z.string(),
        consecutiveFailures: z.number(),
        lastAttemptAt: z.string().nullable(),
        lastSuccessAt: z.string().nullable(),
        lastError: z.string().nullable(),
      }),
    ),
    recentRun: z
      .object({
        id: z.string(),
        status: z.string(),
        startedAt: z.string(),
        finishedAt: z.string().nullable(),
        sourcesChecked: z.number(),
        sourcesFailed: z.number(),
      })
      .nullable(),
  }),
  async execute({ organizationId, onlyFailuresOrGaps }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { listSources } = await import("../../server/database/repositories.js");

    const db = getDb();
    const sources = listSources(db, organizationId);
    const gaps = sources
      .filter((s) => (onlyFailuresOrGaps ? s.consecutive_failures > 0 || s.status_mode === "unavailable" : s.consecutive_failures > 0 || s.status_mode === "unavailable" || !s.enabled))
      .map((s) => ({
        sourceId: s.id,
        name: s.name,
        sourceType: s.source_type,
        statusMode: s.status_mode,
        consecutiveFailures: s.consecutive_failures,
        lastAttemptAt: s.last_attempt_at,
        lastSuccessAt: s.last_success_at,
        lastError: s.last_error,
      }));

    const latestRun = db
      .prepare("SELECT * FROM ingestion_runs WHERE organization_id = ? ORDER BY started_at DESC LIMIT 1")
      .get(organizationId) as unknown as
      | {
          id: string;
          status: string;
          started_at: string;
          finished_at: string | null;
          sources_checked: number;
          sources_failed: number;
        }
      | undefined;

    return {
      totalSources: sources.length,
      healthyCount: sources.filter((s) => s.enabled === 1 && s.consecutive_failures === 0 && s.status_mode !== "unavailable").length,
      failingOrUnavailableCount: gaps.length,
      gaps,
      recentRun: latestRun
        ? {
            id: latestRun.id,
            status: latestRun.status,
            startedAt: latestRun.started_at,
            finishedAt: latestRun.finished_at,
            sourcesChecked: latestRun.sources_checked,
            sourcesFailed: latestRun.sources_failed,
          }
        : null,
    };
  },
});

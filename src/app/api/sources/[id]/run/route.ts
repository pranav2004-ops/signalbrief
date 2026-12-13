import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { getArticle, getSource, recordSourceFetchStatus } from "@server/database/repositories";
import { runSourceIngestion } from "@server/ingestion/service";
import { processArticleIntoIntelligenceAsync } from "@server/pipeline/orchestrator";

export const runtime = "nodejs";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const db = getInitializedDb();
  const source = getSource(db, id);
  if (!source) return NextResponse.json({ error: "Source not found" }, { status: 404 });

  if (source.is_demo_data === 1 && source.url.startsWith("https://demo.signalbrief.local/")) {
    recordSourceFetchStatus(db, {
      sourceId: id,
      ok: source.status_mode !== "unavailable",
      httpStatus: source.status_mode === "unavailable" ? 402 : 200,
      itemsFound: 0,
      itemsNew: 0,
      errorMessage: source.status_mode === "unavailable" ? source.last_error : null,
      durationMs: 12,
    });
    return NextResponse.json({
      ok: source.status_mode !== "unavailable",
      demoSourceChecked: true,
      source: getSource(db, id),
    });
  }

  const res = await runSourceIngestion(db, id);
  const MAX_LLM_ENRICH_PER_RUN = 3;
  let llmEnrichedCount = 0;
  for (const artId of res.articleIds) {
    const art = getArticle(db, artId);
    if (art) {
      const clustered = await processArticleIntoIntelligenceAsync(db, source.organization_id, art, {
        useLlm: llmEnrichedCount < MAX_LLM_ENRICH_PER_RUN,
      });
      if (clustered.llmEnriched) {
        llmEnrichedCount += 1;
      }
    }
  }
  return NextResponse.json({ ...res, llmEnrichedCount, source: getSource(db, id) });
}

import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { loadDemoWorkspace, simulateEveningVoltaraCorrection } from "@server/pipeline/orchestrator";

export const runtime = "nodejs";

export async function POST() {
  const db = getInitializedDb();
  await loadDemoWorkspace(db);
  const result = await simulateEveningVoltaraCorrection(db);
  return NextResponse.json({ ok: true, ...result });
}

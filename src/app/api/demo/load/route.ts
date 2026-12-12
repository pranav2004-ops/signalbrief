import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { loadDemoWorkspace } from "@server/pipeline/orchestrator";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let reset = false;
  try {
    const body = (await request.json()) as { reset?: boolean };
    reset = body.reset === true;
  } catch {
    reset = false;
  }

  const db = getInitializedDb();
  const result = await loadDemoWorkspace(db, { reset });
  return NextResponse.json({ ok: true, ...result });
}

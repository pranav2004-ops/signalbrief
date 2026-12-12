import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { FeedbackTypeSchema } from "@server/domain/types";
import { applyUserFeedback } from "@server/corrections/engine";
import { DEMO_ORG_ID, DEMO_USER_ID } from "@server/demo/sources";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json()) as {
    feedbackType: string;
    reason?: string;
    organizationId?: string;
    userId?: string;
  };
  const parsed = FeedbackTypeSchema.safeParse(body.feedbackType);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid feedbackType" }, { status: 400 });
  }

  const db = getInitializedDb();
  const res = applyUserFeedback(db, {
    userId: body.userId ?? DEMO_USER_ID,
    organizationId: body.organizationId ?? DEMO_ORG_ID,
    storyId: id,
    feedbackType: parsed.data,
    reason: body.reason,
  });
  return NextResponse.json({ ok: true, ...res });
}

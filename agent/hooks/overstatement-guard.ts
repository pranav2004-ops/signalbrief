import { defineState } from "eve/context";
import { defineHook } from "eve/hooks";

const replyBuffer = defineState<Record<string, string>>("overstatement.replyBuffer", () => ({}));
const retryCount = defineState<Record<string, number>>("overstatement.retryCount", () => ({}));

export function detectReplyOverstatement(params: {
  replyText: string;
  lowOrUnverifiedTitles: ReadonlyArray<{ title: string; label: string }>;
  draftTitles: ReadonlyArray<string>;
}): string | null {
  const lower = params.replyText.toLowerCase();
  if (!lower.trim()) return null;

  // Allow negative confirmations like "does not confirm", "unconfirmed", "never confirmed", "not final"
  const scrubbed = lower
    .replace(/\b(?:does not|did not|not|never|cannot)\s+(?:confirm|independently confirm|verify|final)\b/g, "")
    .replace(/\bunconfirmed\b/g, "");

  for (const item of params.lowOrUnverifiedTitles) {
    const keyTokens = item.title
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 4)
      .slice(0, 4);
    const mentionsStory = keyTokens.some((tok) => scrubbed.includes(tok));
    if (
      mentionsStory &&
      /\b(?:high evidence|confirmed by primary|is confirmed|officially confirmed)\b/i.test(scrubbed)
    ) {
      return `Overstatement blocked: "${item.title}" has stored evidence grade "${item.label}", not High/confirmed.`;
    }
  }

  for (const dt of params.draftTitles) {
    const keyTokens = dt
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 4)
      .slice(0, 4);
    if (keyTokens.some((tok) => scrubbed.includes(tok)) && /\b(?:final law|binding gazette|already mandatory)\b/i.test(scrubbed)) {
      return `Overstatement blocked: "${dt}" is still a draft consultation, not final binding law.`;
    }
  }

  return null;
}

export default defineHook({
  events: {
    "content.completed"(event, ctx) {
      if (event.data.phase !== "reply" || event.data.kind !== "text") return;
      const chunk = String(event.data.value ?? "");
      if (!chunk) return;
      const sid = ctx.session.id;
      replyBuffer.update((prev) => ({
        ...prev,
        [sid]: `${prev[sid] ?? ""}${chunk}`,
      }));
    },
    async "turn.settled"(event, ctx) {
      const sid = ctx.session.id;
      const text = replyBuffer.get()[sid] ?? "";
      replyBuffer.update((prev) => {
        const next = { ...prev };
        delete next[sid];
        return next;
      });

      if (event.data.outcome !== "completed" || !text) {
        return;
      }

      try {
        const { getDb } = await import("../../server/database/connection.js");
        const { appendAuditLog, listRegulatoryItems, listStories } = await import("../../server/database/repositories.js");
        const { DEMO_ORG_ID } = await import("../../server/demo/sources.js");

        const db = getDb();
        const lowOrUnverified = listStories(db, DEMO_ORG_ID)
          .filter((s) => s.evidence_label === "Low" || s.evidence_label === "Unverified" || s.evidence_label === "Disputed")
          .map((s) => ({ title: s.title, label: s.evidence_label }));
        const drafts = listRegulatoryItems(db, DEMO_ORG_ID)
          .filter((r) => r.document_type === "draft")
          .map((r) => r.title);

        const violation = detectReplyOverstatement({
          replyText: text,
          lowOrUnverifiedTitles: lowOrUnverified,
          draftTitles: drafts,
        });

        if (!violation) {
          retryCount.update((prev) => ({ ...prev, [sid]: 0 }));
          return;
        }

        appendAuditLog(db, {
          actor: "hook:overstatement-guard",
          event_type: "overstatement_blocked",
          entity_type: "session",
          entity_id: sid,
          details: { violation, excerpt: text.slice(0, 220) },
        });
        ctx.emitData("overstatement_guard", { flagged: true, reason: violation });

        const attempts = retryCount.get()[sid] ?? 0;
        if (attempts < 1) {
          retryCount.update((prev) => ({ ...prev, [sid]: attempts + 1 }));
          ctx.continue(
            `OVERSTATEMENT GUARD: ${violation} Restate your answer strictly matching stored evidence labels and draft status.`,
          );
        }
      } catch {
        // Non-fatal in isolated hook contexts without initialized DB
      }
    },
  },
});

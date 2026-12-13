import { defineSchedule } from "eve/schedules";
import telegram from "../channels/telegram.js";

export default defineSchedule({
  cron: "*/30 * * * *",
  timezone: "Asia/Kolkata",
  async run({ to, waitUntil, appAuth }) {
    waitUntil(
      (async () => {
        const { executeScheduledCycle } = await import("../../server/schedules/runner.js");
        const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
        const hasBot = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && chatId);
        const summary = await executeScheduledCycle({
          scheduleId: "monitoring-cycle",
          skipDirectTelegramSend: hasBot,
        });

        // Push immediately via agent -> Telegram ONLY when an urgent trigger fired
        if (hasBot && chatId && summary.urgentTriggered && summary.digestText) {
          await to(telegram, { chatId }).send(
            `Send this urgent SignalBrief monitoring alert concisely and keep follow-up drafts ready for explicit approval:\n\n${summary.digestText}`,
            { auth: appAuth },
          );
        }
      })(),
    );
  },
});

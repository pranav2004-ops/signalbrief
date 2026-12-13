import { defineSchedule } from "eve/schedules";
import telegram from "../channels/telegram.js";

export default defineSchedule({
  cron: "30 8 * * 1",
  timezone: "Asia/Kolkata",
  async run({ to, waitUntil, appAuth }) {
    waitUntil(
      (async () => {
        const { executeScheduledCycle } = await import("../../server/schedules/runner.js");
        const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
        const hasBot = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && chatId);
        const summary = await executeScheduledCycle({
          scheduleId: "weekly-trend-review",
          skipDirectTelegramSend: hasBot,
        });

        if (hasBot && chatId && summary.digestText) {
          await to(telegram, { chatId }).send(
            `Deliver the weekly Monday 08:30 IST trend summary concisely based on:\n\n${summary.digestText}`,
            { auth: appAuth },
          );
        }
      })(),
    );
  },
});

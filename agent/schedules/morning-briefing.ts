import { defineSchedule } from "eve/schedules";
import telegram from "../channels/telegram.js";

export default defineSchedule({
  cron: "0 8 * * 1-5",
  timezone: "Asia/Kolkata",
  async run({ to, waitUntil, appAuth }) {
    waitUntil(
      (async () => {
        const { executeScheduledCycle } = await import("../../server/schedules/runner.js");
        const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
        const hasBot = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && chatId);
        const summary = await executeScheduledCycle({
          scheduleId: "morning-briefing",
          skipDirectTelegramSend: hasBot,
        });

        if (hasBot && chatId && summary.digestText) {
          await to(telegram, { chatId }).send(
            [
              `Deliver the weekday 08:00 IST Morning Briefing (v${summary.briefingVersion ?? 1}) cleanly in at most 3 scannable items:`,
              `- Verify stored deadlines/page citations with analyse_regulation if needed.`,
              `- Keep every unconfirmed item paired with its 1-line "What would change this".`,
              `- Use only verified evidence grades and end with the compact dropped/watchlist line.`,
              "",
              summary.digestText,
            ].join("\n"),
            { auth: appAuth },
          );
        }
      })(),
    );
  },
});

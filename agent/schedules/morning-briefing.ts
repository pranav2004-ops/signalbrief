import { defineSchedule } from "eve/schedules";

export default defineSchedule({
  cron: "0 8 * * 1-5",
  timezone: "Asia/Kolkata",
  async run({ waitUntil }) {
    waitUntil(
      (async () => {
        const { executeScheduledCycle } = await import("../../server/schedules/runner.js");
        await executeScheduledCycle({ scheduleId: "morning-briefing" });
      })(),
    );
  },
});

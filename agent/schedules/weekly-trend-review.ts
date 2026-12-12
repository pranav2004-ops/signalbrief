import { defineSchedule } from "eve/schedules";

export default defineSchedule({
  cron: "30 8 * * 1",
  timezone: "Asia/Kolkata",
  async run({ waitUntil }) {
    waitUntil(
      (async () => {
        const { executeScheduledCycle } = await import("../../server/schedules/runner.js");
        await executeScheduledCycle({ scheduleId: "weekly-trend-review" });
      })(),
    );
  },
});

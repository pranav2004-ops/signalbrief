import { defineSchedule } from "eve/schedules";

export default defineSchedule({
  cron: "30 8 * * 1",
  timezone: "Asia/Kolkata",
  content: [
    "Run the Monday 08:30 Asia/Kolkata Weekly Trend Review:",
    "1. Call search_story_history with empty query to summarize top stories, corrections, and regulatory deadlines from the past week.",
    "2. Call get_source_health to report persistent monitoring gaps.",
    "3. Call generate_brief with amendmentNote='Weekly Trend Review' to store the weekly briefing snapshot.",
  ].join("\n"),
});

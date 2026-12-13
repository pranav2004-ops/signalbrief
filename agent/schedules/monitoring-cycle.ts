import { defineSchedule } from "eve/schedules";

export default defineSchedule({
  cron: "*/15 * * * *",
  timezone: "Asia/Kolkata",
  content: [
    "Run the 15-minute SignalBrief monitoring cycle:",
    "1. Call news_tracker to scan national and international news sources for relevant company developments.",
    "2. Call get_source_health to identify due or failing sources.",
    "3. Call search_story_history to check for developing stories or newly ingested items.",
    "4. Ensure any corrections propagate before generating an updated briefing.",
    "5. Never publish externally without explicit human approval.",
  ].join("\n"),
});

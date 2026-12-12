import { defineSchedule } from "eve/schedules";

export default defineSchedule({
  cron: "*/30 * * * *",
  timezone: "Asia/Kolkata",
  content: [
    "Run the 30-minute SignalBrief monitoring cycle:",
    "1. Call get_source_health to identify due or failing sources.",
    "2. Call search_story_history to check for developing stories or newly ingested items.",
    "3. Ensure any corrections propagate before generating an updated briefing.",
    "4. Never publish externally without explicit human approval.",
  ].join("\n"),
});

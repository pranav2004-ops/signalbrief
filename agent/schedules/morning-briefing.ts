import { defineSchedule } from "eve/schedules";

export default defineSchedule({
  cron: "0 8 * * 1-5",
  timezone: "Asia/Kolkata",
  content: [
    "Run the scheduled weekday 08:00 Asia/Kolkata Morning Briefing cycle:",
    "1. Call get_source_health to inspect failing or stale sources and record monitoring gaps.",
    "2. Call search_story_history to verify any pending corrections or recent developments.",
    "3. Call generate_brief to persist the new morning briefing version without erasing prior briefings.",
    "4. Do NOT invoke request_external_share_approval automatically; external sharing always requires explicit human approval.",
  ].join("\n"),
});

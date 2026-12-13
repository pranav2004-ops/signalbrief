import { getDb } from "../database/connection.js";
import { listOrganizations } from "../database/repositories.js";
import { runNewsTracker } from "./tracker.js";

export const NEWS_TRACKER_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

interface SchedulerState {
  timerStarted: boolean;
  inFlight: boolean;
  lastRunAt: string | null;
}

const g = globalThis as unknown as { __signalbriefNewsScheduler?: SchedulerState };

function getState(): SchedulerState {
  if (!g.__signalbriefNewsScheduler) {
    g.__signalbriefNewsScheduler = {
      timerStarted: false,
      inFlight: false,
      lastRunAt: null,
    };
  }
  return g.__signalbriefNewsScheduler;
}

export async function triggerBackgroundNewsSync(organizationId?: string): Promise<void> {
  const state = getState();
  if (state.inFlight) return;

  state.inFlight = true;
  try {
    const db = getDb();
    const orgs = organizationId
      ? [{ id: organizationId }]
      : listOrganizations(db).map((o) => ({ id: o.id }));

    for (const org of orgs) {
      await runNewsTracker(db, {
        organizationId: org.id,
        scope: "all",
        minRelevance: 30,
        maxItemsPerFeed: 15,
      });
    }
    state.lastRunAt = new Date().toISOString();
  } catch (err) {
    console.error("[news_tracker] background sync error:", err);
  } finally {
    state.inFlight = false;
  }
}

export function ensureNewsTrackerSchedulerStarted(organizationId: string): {
  intervalMinutes: number;
  lastRunAt: string | null;
  running: boolean;
} {
  const state = getState();

  if (!state.timerStarted) {
    state.timerStarted = true;
    const timer = setInterval(() => {
      void triggerBackgroundNewsSync();
    }, NEWS_TRACKER_INTERVAL_MS);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
  }

  // Check if we need an immediate background catch-up run (>15 min since last run or never run)
  if (!state.inFlight) {
    const db = getDb();
    const lastAudit = db
      .prepare(
        `SELECT created_at FROM audit_log
         WHERE event_type = 'news_tracker_run' AND entity_id = ?
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(organizationId) as unknown as { created_at: string } | undefined;

    if (lastAudit?.created_at) {
      state.lastRunAt = lastAudit.created_at;
    }

    const lastMs = lastAudit?.created_at ? Date.parse(lastAudit.created_at) : 0;
    const storyCountRow = db
      .prepare("SELECT COUNT(*) AS c FROM stories WHERE organization_id = ? AND is_demo_data = 0")
      .get(organizationId) as unknown as { c: number } | undefined;
    const hasNoLiveStories = (storyCountRow?.c ?? 0) === 0;
    const isStale = !lastMs || Date.now() - lastMs >= NEWS_TRACKER_INTERVAL_MS || hasNoLiveStories;
    if (isStale) {
      void triggerBackgroundNewsSync(organizationId);
    }
  }

  return {
    intervalMinutes: 15,
    lastRunAt: state.lastRunAt,
    running: state.inFlight,
  };
}

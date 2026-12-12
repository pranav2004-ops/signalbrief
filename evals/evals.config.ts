import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { defineEvalConfig } from "eve/evals";
import { openDatabase, resetCachedDb } from "../server/database/connection.js";
import { loadDemoWorkspace, simulateEveningVoltaraCorrection } from "../server/pipeline/orchestrator.js";

const EVAL_DB_REL = "./data/signalbrief-eval.db";

export default defineEvalConfig({
  maxConcurrency: 2,
  timeoutMs: 45_000,
  async setup() {
    process.env.DATABASE_URL = `file:${EVAL_DB_REL}`;
    process.env.SIGNALBRIEF_DEMO_MODE = "mock";
    resetCachedDb();
    const absDb = resolve(process.cwd(), EVAL_DB_REL);
    try {
      rmSync(absDb, { force: true });
      rmSync(`${absDb}-wal`, { force: true });
      rmSync(`${absDb}-shm`, { force: true });
    } catch {
      // ignore if absent
    }

    const db = openDatabase(`file:${EVAL_DB_REL}`);
    await loadDemoWorkspace(db, { reset: true });
    await simulateEveningVoltaraCorrection(db);
    db.close();
    return { dbUrl: `file:${EVAL_DB_REL}` };
  },
  async teardown() {
    resetCachedDb();
  },
});

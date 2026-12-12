import { spawnSync } from "node:child_process";

const env = {
  ...process.env,
  SIGNALBRIEF_DEMO_MODE: process.env.SIGNALBRIEF_DEMO_MODE || "mock",
  DATABASE_URL: process.env.DATABASE_URL || "file:./data/signalbrief-eval.db",
};

const result = spawnSync(
  process.execPath,
  ["./node_modules/eve/bin/eve.js", "eval", ...process.argv.slice(2)],
  {
    stdio: "inherit",
    env,
  },
);

process.exit(result.status ?? 1);

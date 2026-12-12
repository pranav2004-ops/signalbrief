import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const liveIdx = args.indexOf("--live");
const isLive = liveIdx !== -1;
const passArgs = args.filter((a) => a !== "--live");

function loadDotEnvLocal() {
  const loaded = {};
  const envPath = resolve(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return loaded;
  const content = readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      loaded[key] = val;
    }
  }
  return loaded;
}

const dotEnvLocal = isLive ? loadDotEnvLocal() : {};

const env = {
  ...process.env,
  ...dotEnvLocal,
  SIGNALBRIEF_DEMO_MODE: isLive ? "openrouter" : process.env.SIGNALBRIEF_DEMO_MODE || "mock",
  DATABASE_URL: process.env.DATABASE_URL || "file:./data/signalbrief-eval.db",
};

if (isLive && !env.OPENROUTER_API_KEY) {
  console.error("Cannot run live evals: OPENROUTER_API_KEY is not set in environment or .env.local.");
  process.exit(1);
}

if (isLive) {
  console.log(`Running eve evals LIVE against OpenRouter model: ${env.SIGNALBRIEF_MODEL || "nvidia/nemotron-3.5-lightning:free"}`);
}

const result = spawnSync(
  process.execPath,
  ["./node_modules/eve/bin/eve.js", "eval", ...passArgs],
  {
    stdio: "inherit",
    env,
  },
);

process.exit(result.status ?? 1);

import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "./migrations.js";

export function resolveDatabasePath(databaseUrl?: string): string {
  const candidate = (databaseUrl ?? process.env.DATABASE_URL ?? "").trim();
  const defaultPath =
    process.env.VERCEL === "1" || process.env.VERCEL === "true"
      ? "file:/tmp/signalbrief.db"
      : "file:./data/signalbrief.db";
  const raw = !candidate || candidate === "undefined" || candidate === "null" ? defaultPath : candidate;
  if (raw === ":memory:" || raw === "file::memory:") {
    return ":memory:";
  }
  const stripped = raw.startsWith("file:") ? raw.slice(5) : raw;
  return resolve(process.cwd(), stripped);
}

export function openDatabase(databaseUrl?: string): DatabaseSync {
  const dbPath = resolveDatabasePath(databaseUrl);
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  db.exec("PRAGMA busy_timeout = 5000;");
  runMigrations(db);
  return db;
}

let cachedDb: DatabaseSync | null = null;
let cachedPath: string | null = null;

export function getDb(databaseUrl?: string): DatabaseSync {
  const targetPath = resolveDatabasePath(databaseUrl);
  if (cachedDb && cachedPath === targetPath) {
    return cachedDb;
  }
  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // Ignore close errors when switching database paths
    }
  }
  cachedDb = openDatabase(targetPath);
  cachedPath = targetPath;
  return cachedDb;
}

export function resetCachedDb(): void {
  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // Ignore close errors
    }
    cachedDb = null;
    cachedPath = null;
  }
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if connection already aborted
    }
    throw error;
  }
}

export function checkDatabaseHealth(db: DatabaseSync): { ok: boolean; error?: string } {
  try {
    const row = db.prepare("SELECT 1 AS ok").get() as { ok?: number } | undefined;
    return { ok: row?.ok === 1 };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

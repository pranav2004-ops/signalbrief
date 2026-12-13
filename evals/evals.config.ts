import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { defineEvalConfig } from "eve/evals";
import { openDatabase, resetCachedDb } from "../server/database/connection.js";
import { buildManualDocument } from "../server/ingestion/adapters/manual-adapter.js";
import { persistRawDocument } from "../server/ingestion/service.js";
import {
  loadDemoWorkspace,
  processArticleIntoIntelligence,
  simulateEveningVoltaraCorrection,
} from "../server/pipeline/orchestrator.js";
import { DEMO_ORG_ID } from "../server/demo/sources.js";

const EVAL_DB_REL = "./data/signalbrief-eval.db";

export default defineEvalConfig({
  maxConcurrency: 1,
  timeoutMs: 120_000,
  async setup() {
    process.env.DATABASE_URL = `file:${EVAL_DB_REL}`;
    if (!process.env.SIGNALBRIEF_DEMO_MODE) {
      process.env.SIGNALBRIEF_DEMO_MODE = "mock";
    }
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

    // Seed unseen Day-2 generalization cases into the eval workspace
    const unseenDocs = [
      buildManualDocument({
        sourceId: "src_trade_newsletter",
        url: "https://unseen.eval.local/zentrix-11-morning-1",
        title: "Trade Note: Zentrix LFP cell prices allegedly rising 11% next quarter",
        bodyText:
          "Unnamed sources familiar with Zentrix distribution say contract LFP pricing could increase 11% in Q1 2027. No official notice has been issued.",
        publishedAt: "2026-12-13T02:00:00.000Z",
      }),
      buildManualDocument({
        sourceId: "src_industry_portal",
        url: "https://unseen.eval.local/zentrix-11-morning-2",
        title: "Zentrix confirms 11% LFP cell price hike for Q1 contracts",
        bodyText:
          "According to unnamed sources, Zentrix is preparing an 11% LFP hike. Zentrix did not respond and no formal circular exists.",
        publishedAt: "2026-12-13T02:25:00.000Z",
      }),
      buildManualDocument({
        sourceId: "src_voltara_correction",
        url: "https://unseen.eval.local/zentrix-4-correction",
        title: "Correction Notice: Zentrix LFP price adjustment is 4%, applies only below 2 MWh",
        bodyText:
          "CORRECTION NOTICE: Clarifying earlier trade reports citing an 11% hike: Zentrix revised Q1 2027 pricing is 4% (not 11%) and applies exclusively below 2 MWh per quarter.",
        publishedAt: "2026-12-13T12:30:00.000Z",
      }),
      buildManualDocument({
        sourceId: "src_industry_portal",
        url: "https://unseen.eval.local/voltara-nmc-13pct",
        title: "Voltara NMC 811 cathode cell prices expected to rise 13% next year",
        bodyText:
          "Battery pricing report: Voltara's NMC 811 automotive cells could climb 13% due to nickel and cobalt sulfate cost spikes.",
        publishedAt: "2026-12-13T04:15:00.000Z",
      }),
      buildManualDocument({
        sourceId: "src_trade_newsletter",
        url: "https://unseen.eval.local/helios-sodium-18",
        title: "Helios confirms 18% sodium-ion cell price hike from Q2",
        bodyText:
          "Unnamed distributors claim Helios sodium-ion contract pricing is expected to rise 18%, though no official notice exists.",
        publishedAt: "2026-12-13T03:00:00.000Z",
      }),
      buildManualDocument({
        sourceId: "src_voltara_correction",
        url: "https://unseen.eval.local/helios-sodium-5",
        title: "Correction Notice: Helios sodium-ion increase is 5% (not 18%) below 500 kWh",
        bodyText:
          "Correction Notice: Helios sodium-ion price adjustment is 5% instead of 18%, applying strictly below 500 kWh orders.",
        publishedAt: "2026-12-13T11:30:00.000Z",
      }),
    ];

    for (const raw of unseenDocs) {
      const { article } = persistRawDocument(db, raw, { isDemoData: false });
      processArticleIntoIntelligence(db, DEMO_ORG_ID, article);
    }

    db.close();
    return { dbUrl: `file:${EVAL_DB_REL}` };
  },
  async teardown() {
    resetCachedDb();
  },
});

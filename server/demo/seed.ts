import type { DatabaseSync } from "node:sqlite";
import { withTransaction } from "../database/connection.js";
import {
  appendAuditLog,
  nowIso,
  upsertOrganization,
  upsertSource,
  upsertTopic,
  upsertUser,
} from "../database/repositories.js";
import { DEFAULT_RELEVANCE_WEIGHTS } from "../domain/types.js";
import {
  buildDemoSources,
  buildValidatedLivePublicSources,
  DEMO_ORG_ID,
  DEMO_USER_ID,
  SECONDARY_ORG_ID,
  SECONDARY_USER_ID,
} from "./sources.js";

export function seedProfilesAndSources(db: DatabaseSync): {
  primaryOrgId: string;
  secondaryOrgId: string;
  sourcesSeeded: number;
} {
  return withTransaction(db, () => {
    const ts = nowIso();

    // Primary user & company profile: Rohan Mehta / VoltPack Systems
    upsertUser(db, {
      id: DEMO_USER_ID,
      name: "Rohan Mehta",
      email: "rohan.mehta@voltpack.demo",
      timezone: "Asia/Kolkata",
      language: "en",
      created_at: ts,
      updated_at: ts,
    });

    upsertOrganization(db, {
      id: DEMO_ORG_ID,
      user_id: DEMO_USER_ID,
      name: "VoltPack Systems Pvt. Ltd. (Illustrative Fictional Company)",
      industry: "EV Battery Pack Manufacturing",
      description:
        "Illustrative Bengaluru-based electric two-wheeler and three-wheeler battery pack manufacturer procuring LFP and NMC cells in 0.4–2.5 MWh monthly batches.",
      geography: "India (Bengaluru, Karnataka; nationwide 2W/3W OEM customers)",
      business_model: "B2B OEM & fleet battery pack assembly (L1/L2/L5)",
      procurement_profile:
        "Procures prismatic LFP and cylindrical NMC cells from Voltara and Tier-1/2 regional suppliers; typical quarterly/monthly orders range from 0.6 MWh (pilot/spare batches) to 2.2 MWh (mainline OEM schedules).",
      customer_segments: "Indian electric 2-wheeler OEMs, L5 cargo 3-wheeler fleets",
      competitors_json: JSON.stringify(["ApexCell Packs", "GridVolt Mobility", "Kestrel Energy"]),
      suppliers_json: JSON.stringify(["Voltara Cells", "SinoLFP Trading", "IndiBMS Components"]),
      strategic_priorities_json: JSON.stringify([
        "SB-EVB-204 / EV thermal safety compliance ahead of certification windows",
        "Protect LFP cell gross margins under sub-1 MWh and 1-3 MWh procurement tiers",
        "Zero field thermal safety incidents on Bengaluru & Pune fleet deployments",
        "Expand 2W OEM supply contracts while managing supplier concentration risk",
      ]),
      risk_tolerance: "conservative_safety_first",
      relevance_weights_json: JSON.stringify(DEFAULT_RELEVANCE_WEIGHTS),
      ignored_topics_json: JSON.stringify(["stationary grid storage >50 kWh", "consumer AA batteries"]),
      preferred_briefing_length: "concise",
      is_demo_data: 1,
      created_at: ts,
      updated_at: ts,
    });

    const evTopics = [
      {
        id: "top_bis_ais",
        name: "EV Battery Safety & Regulatory Standards Compliance",
        description: "Battery safety standards, thermal propagation, and BMS telemetry mandates.",
        category: "regulation",
        keywords: ["SB-EVB-204", "SBN-9902", "SB-REG-27", "AIS-156", "IS 17855", "BIS", "thermal propagation", "certification"],
        priority: 1.5,
      },
      {
        id: "top_cell_pricing",
        name: "LFP & NMC Cell Procurement & Pricing",
        description: "Supplier pricing, MOQ tiers, Voltara contract adjustments, lithium/nickel/graphite inputs.",
        category: "procurement",
        keywords: ["Voltara", "LFP", "NMC", "lithium", "लिथियम", "cell price", "MWh", "cathode"],
        priority: 1.4,
      },
      {
        id: "top_safety_recalls",
        name: "Thermal Events, Recalls & Field Quality",
        description: "Cell batch defects, thermal runaway warnings, BMS faults, warranty recalls.",
        category: "safety",
        keywords: ["thermal", "runaway", "recall", "VP-2611", "batch", "temperature", "BMS"],
        priority: 1.6,
      },
      {
        id: "top_oem_competitors",
        name: "OEM Supplier Changes & Competitor Capacity",
        description: "2W/3W OEM vendor shifts, competitor factories, Kestrel/ApexCell announcements.",
        category: "market",
        keywords: ["OEM", "2W", "3W", "Kestrel", "ApexCell", "solid-state", "tender", "supplier"],
        priority: 1.1,
      },
    ];

    for (const t of evTopics) {
      upsertTopic(db, {
        id: t.id,
        organization_id: DEMO_ORG_ID,
        name: t.name,
        description: t.description,
        category: t.category,
        keywords_json: JSON.stringify(t.keywords),
        priority: t.priority,
        is_active: 1,
      });
    }

    const demoSources = buildDemoSources(DEMO_ORG_ID);
    for (const s of demoSources) {
      upsertSource(db, { ...s, created_at: ts, updated_at: ts });
    }

    // Secondary unrelated industry profile: Kavita Rao / AgriCold Logistics (Pune)
    upsertUser(db, {
      id: SECONDARY_USER_ID,
      name: "Kavita Rao",
      email: "kavita.rao@agricold.demo",
      timezone: "Asia/Kolkata",
      language: "en",
      created_at: ts,
      updated_at: ts,
    });

    upsertOrganization(db, {
      id: SECONDARY_ORG_ID,
      user_id: SECONDARY_USER_ID,
      name: "AgriCold Logistics Pvt. Ltd. (Illustrative Fictional Company)",
      industry: "Cold-Chain & Pharma Logistics",
      description:
        "Illustrative Pune-based refrigerated transport and cold-storage operator managing FSSAI and CDSCO temperature-controlled corridors.",
      geography: "Western India (Pune, Mumbai, Nashik)",
      business_model: "Temperature-controlled 3PL & cold warehouse network",
      procurement_profile: "Reefer diesel units, glycol chillers, IoT temperature loggers, cold-room insulation.",
      customer_segments: "Biopharma exporters, dairy & horticulture cooperatives",
      competitors_json: JSON.stringify(["SnowLine Freight", "FrostHub India"]),
      suppliers_json: JSON.stringify(["ThermoKing India", "ColdSense IoT"]),
      strategic_priorities_json: JSON.stringify([
        "CDSCO Good Distribution Practice compliance",
        "Cold-chain diesel and electricity tariff hedging",
        "Zero excursion tolerance on vaccine shipments",
      ]),
      risk_tolerance: "low",
      relevance_weights_json: JSON.stringify(DEFAULT_RELEVANCE_WEIGHTS),
      ignored_topics_json: JSON.stringify(["two-wheeler battery packs", "LFP cell pricing"]),
      preferred_briefing_length: "concise",
      is_demo_data: 1,
      created_at: ts,
      updated_at: ts,
    });

    upsertTopic(db, {
      id: "top_agricold_cdsco",
      organization_id: SECONDARY_ORG_ID,
      name: "CDSCO & FSSAI Cold-Chain Compliance",
      description: "Regulatory rules for refrigerated pharma and food transport.",
      category: "regulation",
      keywords_json: JSON.stringify(["CDSCO", "FSSAI", "cold chain", "refrigerated", "vaccine", "temperature excursion"]),
      priority: 1.5,
      is_active: 1,
    });

    upsertSource(db, {
      id: "src_agricold_trade",
      organization_id: SECONDARY_ORG_ID,
      name: "India Cold Chain Review (Demo)",
      source_type: "rss",
      url: "https://demo.signalbrief.local/sources/cold-chain-review",
      feed_url: "https://demo.signalbrief.local/feeds/cold-chain.xml",
      language: "en",
      source_category: "trade_newsletter",
      authority_tier: "specialist_trade",
      enabled: 1,
      poll_interval_minutes: 60,
      etag: null,
      last_modified: null,
      last_cursor: null,
      last_attempt_at: ts,
      last_success_at: ts,
      last_new_item_at: null,
      last_error: null,
      consecutive_failures: 0,
      status_mode: "demo_fixture",
      is_demo_data: 1,
      created_at: ts,
      updated_at: ts,
    });

    appendAuditLog(db, {
      actor: "system:seed",
      event_type: "demo_profiles_seeded",
      entity_type: "organization",
      entity_id: DEMO_ORG_ID,
      details: { sourcesCount: demoSources.length, secondaryOrgId: SECONDARY_ORG_ID },
    });

    return {
      primaryOrgId: DEMO_ORG_ID,
      secondaryOrgId: SECONDARY_ORG_ID,
      sourcesSeeded: demoSources.length,
    };
  });
}

export function seedValidatedLivePublicSources(db: DatabaseSync, orgId: string = DEMO_ORG_ID): number {
  const ts = nowIso();
  const liveSources = buildValidatedLivePublicSources(orgId);
  for (const src of liveSources) {
    const existing = db.prepare("SELECT id FROM sources WHERE id = ?").get(src.id);
    if (!existing) {
      upsertSource(db, {
        ...src,
        created_at: ts,
        updated_at: ts,
      });
    }
  }
  return liveSources.length;
}

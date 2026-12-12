import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDatabase, withTransaction } from "../server/database/connection.js";
import { runMigrations } from "../server/database/migrations.js";
import {
  appendAuditLog,
  getOrganization,
  getStoryDetail,
  insertArticle,
  insertClaim,
  insertClaimEvidence,
  linkStoryArticle,
  listAuditLogs,
  listOrganizations,
  listSources,
  upsertStory,
} from "../server/database/repositories.js";
import { DEMO_ORG_ID, SECONDARY_ORG_ID } from "../server/demo/sources.js";
import { seedProfilesAndSources } from "../server/demo/seed.js";

describe("Phase 1: Data foundation & SQLite persistence", () => {
  it("runs migrations idempotently and seeds 50 demo sources across two distinct industry profiles", () => {
    const db = openDatabase(":memory:");
    const secondPass = runMigrations(db);
    expect(secondPass).toBe(0);

    const seeded = seedProfilesAndSources(db);
    expect(seeded.sourcesSeeded).toBe(50);

    const orgs = listOrganizations(db);
    expect(orgs.length).toBe(2);
    expect(getOrganization(db, DEMO_ORG_ID)?.industry).toBe("EV Battery Pack Manufacturing");
    expect(getOrganization(db, SECONDARY_ORG_ID)?.industry).toBe("Cold-Chain & Pharma Logistics");

    const sources = listSources(db, DEMO_ORG_ID);
    expect(sources.length).toBe(50);
    expect(sources.some((s) => s.status_mode === "unavailable")).toBe(true);
    db.close();
  });

  it("persists articles, stories, claims, evidence, and audit logs across database restart", () => {
    const tmpBase = join(process.cwd(), "tmp");
    mkdirSync(tmpBase, { recursive: true });
    const dir = mkdtempSync(join(tmpBase, "sb-phase1-"));
    const dbFile = join(dir, "test.db");

    let db1: ReturnType<typeof openDatabase> | null = null;
    let db2: ReturnType<typeof openDatabase> | null = null;
    try {
      db1 = openDatabase(dbFile);
      seedProfilesAndSources(db1);

      insertArticle(db1, {
        id: "art_test_1",
        source_id: "src_trade_newsletter",
        canonical_url: "https://demo.signalbrief.local/test/voltara-1",
        original_url: "https://demo.signalbrief.local/test/voltara-1?utm_source=x",
        title: "Voltara LFP cell prices allegedly rising 8%",
        body_text: "Unnamed sources say Voltara LFP cell prices may increase 8% next quarter.",
        original_language: "en",
        translated_title: null,
        translated_summary: null,
        author: "Desk",
        published_at: "2026-12-12T01:45:00.000Z",
        first_seen_at: "2026-12-12T02:00:00.000Z",
        fetched_at: "2026-12-12T02:00:00.000Z",
        content_hash: "hash_1",
        title_hash: "thash_1",
        metadata_json: "{}",
        extraction_status: "success",
        extraction_quality: "high",
        is_paywalled: 0,
        is_retracted: 0,
        is_demo_data: 1,
      });

      upsertStory(db1, {
        id: "story_test_1",
        organization_id: DEMO_ORG_ID,
        title: "Voltara LFP cell price increase rumour",
        canonical_summary: "Reported 8% LFP price increase from unnamed sources.",
        category: "procurement",
        status: "developing",
        first_seen_at: "2026-12-12T02:00:00.000Z",
        last_updated_at: "2026-12-12T02:00:00.000Z",
        relevance_score: 78,
        relevance_breakdown_json: JSON.stringify({ business_relevance: 22 }),
        relevance_explanation: "Directly affects LFP supplier Voltara.",
        evidence_label: "Low",
        evidence_explanation: "Relies on unnamed distributor sources.",
        missing_evidence_json: JSON.stringify(["Direct confirmation from Voltara"]),
        urgency: "high",
        novelty_score: 8,
        recommended_action: "verify with supplier",
        safety_watch: 0,
        is_demo_data: 1,
      });

      linkStoryArticle(db1, {
        storyId: "story_test_1",
        articleId: "art_test_1",
        relationshipType: "initial_report",
        similarityScore: 1,
        rationale: "Initial report",
      });

      insertClaim(db1, {
        id: "claim_test_1",
        story_id: "story_test_1",
        claim_text: "Voltara will raise LFP cell prices by 8% next quarter",
        subject: "Voltara Cells",
        predicate: "increase_price",
        claim_type: "price_change",
        claim_status: "attributed",
        value_json: JSON.stringify({ percentage: 8, product: "LFP cells" }),
        applicability_text: "All LFP orders",
        valid_from: "2027-Q1",
        valid_to: null,
        created_at: "2026-12-12T02:00:00.000Z",
        supersedes_claim_id: null,
      });

      insertClaimEvidence(db1, {
        id: "ev_test_1",
        claim_id: "claim_test_1",
        article_id: "art_test_1",
        quoted_text: "Industry sources say Voltara Cells may raise contract prices by 8%",
        page_number: null,
        section_heading: null,
        paragraph_index: 0,
        evidence_type: "unnamed_source",
        source_independence_group: "grp_voltara_unnamed_1",
        upstream_origin: "unnamed_distributor",
        independence_confidence: "likely",
        supports_or_refutes: "supports",
        created_at: "2026-12-12T02:00:00.000Z",
      });

      appendAuditLog(db1, {
        actor: "pipeline",
        event_type: "story_created",
        entity_type: "story",
        entity_id: "story_test_1",
      });
      db1.close();
      db1 = null;

      // Reopen DB from disk (simulate restart)
      db2 = openDatabase(dbFile);
      const detail = getStoryDetail(db2, "story_test_1");
      expect(detail).not.toBeNull();
      expect(detail?.articles.length).toBe(1);
      expect(detail?.claims[0]?.claim_status).toBe("attributed");
      expect(detail?.evidence[0]?.source_independence_group).toBe("grp_voltara_unnamed_1");
      expect(listAuditLogs(db2).some((a) => a.entity_id === "story_test_1")).toBe(true);
      db2.close();
      db2 = null;
    } finally {
      try { db1?.close(); } catch {}
      try { db2?.close(); } catch {}
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("enforces foreign keys and rolls back failed transactions cleanly", () => {
    const db = openDatabase(":memory:");
    seedProfilesAndSources(db);

    expect(() => {
      withTransaction(db, () => {
        appendAuditLog(db, {
          actor: "test",
          event_type: "should_rollback",
          entity_type: "story",
          entity_id: "none",
        });
        // Invalid foreign key on source_id
        insertArticle(db, {
          id: "bad_art",
          source_id: "nonexistent_source",
          canonical_url: "https://example.com/1",
          original_url: "https://example.com/1",
          title: "Bad",
          body_text: "Bad",
          original_language: "en",
          translated_title: null,
          translated_summary: null,
          author: null,
          published_at: null,
          first_seen_at: "2026-12-12T00:00:00.000Z",
          fetched_at: "2026-12-12T00:00:00.000Z",
          content_hash: "h",
          title_hash: "th",
          metadata_json: "{}",
          extraction_status: "success",
          extraction_quality: "high",
          is_paywalled: 0,
          is_retracted: 0,
          is_demo_data: 0,
        });
      });
    }).toThrow();

    expect(listAuditLogs(db).some((a) => a.event_type === "should_rollback")).toBe(false);
    db.close();
  });
});

import type { DatabaseSync } from "node:sqlite";

export interface Migration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "001_initial_signalbrief_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT,
        timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
        language TEXT NOT NULL DEFAULT 'en',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        industry TEXT NOT NULL,
        description TEXT NOT NULL,
        geography TEXT NOT NULL,
        business_model TEXT NOT NULL,
        procurement_profile TEXT NOT NULL,
        customer_segments TEXT NOT NULL,
        competitors_json TEXT NOT NULL DEFAULT '[]',
        suppliers_json TEXT NOT NULL DEFAULT '[]',
        strategic_priorities_json TEXT NOT NULL DEFAULT '[]',
        risk_tolerance TEXT NOT NULL DEFAULT 'moderate',
        relevance_weights_json TEXT NOT NULL DEFAULT '{"business_relevance":25,"financial_impact":20,"urgency":15,"strategic_significance":15,"safety_compliance":15,"novelty":10}',
        ignored_topics_json TEXT NOT NULL DEFAULT '[]',
        preferred_briefing_length TEXT NOT NULL DEFAULT 'concise',
        is_demo_data INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS topics (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL,
        keywords_json TEXT NOT NULL DEFAULT '[]',
        priority REAL NOT NULL DEFAULT 1.0,
        is_active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS sources (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        source_type TEXT NOT NULL,
        url TEXT NOT NULL,
        feed_url TEXT,
        language TEXT NOT NULL DEFAULT 'en',
        source_category TEXT NOT NULL,
        authority_tier TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        poll_interval_minutes INTEGER NOT NULL DEFAULT 30,
        etag TEXT,
        last_modified TEXT,
        last_cursor TEXT,
        last_attempt_at TEXT,
        last_success_at TEXT,
        last_new_item_at TEXT,
        last_error TEXT,
        consecutive_failures INTEGER NOT NULL DEFAULT 0,
        status_mode TEXT NOT NULL DEFAULT 'configured',
        is_demo_data INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS articles (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
        canonical_url TEXT NOT NULL,
        original_url TEXT NOT NULL,
        title TEXT NOT NULL,
        body_text TEXT NOT NULL,
        original_language TEXT NOT NULL DEFAULT 'en',
        translated_title TEXT,
        translated_summary TEXT,
        author TEXT,
        published_at TEXT,
        first_seen_at TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        title_hash TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        extraction_status TEXT NOT NULL DEFAULT 'success',
        extraction_quality TEXT NOT NULL DEFAULT 'high',
        is_paywalled INTEGER NOT NULL DEFAULT 0,
        is_retracted INTEGER NOT NULL DEFAULT 0,
        is_demo_data INTEGER NOT NULL DEFAULT 0,
        UNIQUE(source_id, canonical_url)
      );

      CREATE TABLE IF NOT EXISTS article_pages (
        id TEXT PRIMARY KEY,
        article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        page_number INTEGER NOT NULL,
        section_heading TEXT,
        text_content TEXT NOT NULL,
        tables_json TEXT,
        is_ocr INTEGER NOT NULL DEFAULT 0,
        extraction_quality TEXT NOT NULL DEFAULT 'high',
        UNIQUE(article_id, page_number)
      );

      CREATE TABLE IF NOT EXISTS article_snapshots (
        id TEXT PRIMARY KEY,
        article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        body_text TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        captured_at TEXT NOT NULL,
        reason TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stories (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        canonical_summary TEXT NOT NULL,
        category TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        first_seen_at TEXT NOT NULL,
        last_updated_at TEXT NOT NULL,
        relevance_score REAL NOT NULL DEFAULT 0,
        relevance_breakdown_json TEXT NOT NULL DEFAULT '{}',
        relevance_explanation TEXT NOT NULL DEFAULT '',
        evidence_label TEXT NOT NULL DEFAULT 'Unverified',
        evidence_explanation TEXT NOT NULL DEFAULT '',
        missing_evidence_json TEXT NOT NULL DEFAULT '[]',
        urgency TEXT NOT NULL DEFAULT 'normal',
        novelty_score REAL NOT NULL DEFAULT 0,
        recommended_action TEXT NOT NULL DEFAULT 'monitor next notification',
        safety_watch INTEGER NOT NULL DEFAULT 0,
        is_demo_data INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS story_articles (
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        relationship_type TEXT NOT NULL,
        similarity_score REAL NOT NULL DEFAULT 1.0,
        rationale TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        PRIMARY KEY (story_id, article_id)
      );

      CREATE TABLE IF NOT EXISTS claims (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        claim_text TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        predicate TEXT NOT NULL DEFAULT '',
        claim_type TEXT NOT NULL,
        claim_status TEXT NOT NULL,
        value_json TEXT NOT NULL DEFAULT '{}',
        applicability_text TEXT,
        valid_from TEXT,
        valid_to TEXT,
        created_at TEXT NOT NULL,
        supersedes_claim_id TEXT REFERENCES claims(id)
      );

      CREATE TABLE IF NOT EXISTS claim_evidence (
        id TEXT PRIMARY KEY,
        claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
        article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        quoted_text TEXT NOT NULL,
        page_number INTEGER,
        section_heading TEXT,
        paragraph_index INTEGER,
        evidence_type TEXT NOT NULL,
        source_independence_group TEXT NOT NULL,
        upstream_origin TEXT,
        independence_confidence TEXT NOT NULL DEFAULT 'unknown',
        supports_or_refutes TEXT NOT NULL DEFAULT 'supports',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS corrections (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        correcting_article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        original_article_id TEXT REFERENCES articles(id) ON DELETE SET NULL,
        old_claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
        new_claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
        correction_type TEXT NOT NULL,
        change_summary TEXT NOT NULL,
        old_value_json TEXT NOT NULL DEFAULT '{}',
        new_value_json TEXT NOT NULL DEFAULT '{}',
        detected_at TEXT NOT NULL,
        review_status TEXT NOT NULL DEFAULT 'applied'
      );

      CREATE TABLE IF NOT EXISTS regulatory_items (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        issuing_authority TEXT NOT NULL,
        document_type TEXT NOT NULL,
        document_status TEXT NOT NULL,
        document_number TEXT,
        title TEXT NOT NULL,
        publication_date TEXT,
        consultation_opening_date TEXT,
        effective_date TEXT,
        comment_deadline TEXT,
        comment_deadline_raw TEXT,
        comment_deadline_basis TEXT,
        deadline_confidence TEXT NOT NULL DEFAULT 'unknown',
        applicability TEXT NOT NULL DEFAULT '',
        affected_products TEXT NOT NULL DEFAULT '',
        affected_geographies TEXT NOT NULL DEFAULT '',
        affected_entities TEXT NOT NULL DEFAULT '',
        exemptions TEXT,
        transition_period TEXT,
        relevant_sections_json TEXT NOT NULL DEFAULT '[]',
        extraction_limitations TEXT,
        supersedes_document_id TEXT REFERENCES regulatory_items(id),
        source_url TEXT NOT NULL,
        last_verified_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS briefings (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        version INTEGER NOT NULL DEFAULT 1,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'current',
        content_json TEXT NOT NULL,
        supersedes_briefing_id TEXT REFERENCES briefings(id),
        amendment_note TEXT
      );

      CREATE TABLE IF NOT EXISTS user_feedback (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        feedback_type TEXT NOT NULL,
        reason TEXT,
        preference_delta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ingestion_runs (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        trigger_type TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        sources_checked INTEGER NOT NULL DEFAULT 0,
        sources_failed INTEGER NOT NULL DEFAULT 0,
        articles_ingested INTEGER NOT NULL DEFAULT 0,
        duplicates_skipped INTEGER NOT NULL DEFAULT 0,
        stories_updated INTEGER NOT NULL DEFAULT 0,
        error_summary TEXT
      );

      CREATE TABLE IF NOT EXISTS source_fetch_logs (
        id TEXT PRIMARY KEY,
        run_id TEXT REFERENCES ingestion_runs(id) ON DELETE SET NULL,
        source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        http_status INTEGER,
        items_found INTEGER NOT NULL DEFAULT 0,
        items_new INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        fetched_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS story_events (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        article_id TEXT REFERENCES articles(id) ON DELETE SET NULL,
        claim_id TEXT REFERENCES claims(id) ON DELETE SET NULL,
        correction_id TEXT REFERENCES corrections(id) ON DELETE SET NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        occurred_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_actions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        story_id TEXT REFERENCES stories(id) ON DELETE SET NULL,
        action_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'recorded',
        payload_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY,
        actor TEXT NOT NULL,
        event_type TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS watchlist (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        story_id TEXT REFERENCES stories(id) ON DELETE CASCADE,
        topic_name TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'watching',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS saved_searches (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        query_text TEXT NOT NULL,
        filters_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS model_usage (
        id TEXT PRIMARY KEY,
        session_id TEXT,
        operation TEXT NOT NULL,
        model_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        error_kind TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notification_outbox (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        story_id TEXT REFERENCES stories(id) ON DELETE SET NULL,
        briefing_id TEXT REFERENCES briefings(id) ON DELETE SET NULL,
        channel TEXT NOT NULL,
        recipient TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending_approval',
        approval_metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_articles_canonical_url ON articles(canonical_url);
      CREATE INDEX IF NOT EXISTS idx_articles_content_hash ON articles(content_hash);
      CREATE INDEX IF NOT EXISTS idx_articles_title_hash ON articles(title_hash);
      CREATE INDEX IF NOT EXISTS idx_articles_source_id ON articles(source_id);
      CREATE INDEX IF NOT EXISTS idx_articles_published_at ON articles(published_at);
      CREATE INDEX IF NOT EXISTS idx_stories_org_updated ON stories(organization_id, last_updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_story_articles_story ON story_articles(story_id);
      CREATE INDEX IF NOT EXISTS idx_claims_story_status ON claims(story_id, claim_status);
      CREATE INDEX IF NOT EXISTS idx_claim_evidence_claim ON claim_evidence(claim_id);
      CREATE INDEX IF NOT EXISTS idx_claim_evidence_group ON claim_evidence(source_independence_group);
      CREATE INDEX IF NOT EXISTS idx_corrections_story ON corrections(story_id);
      CREATE INDEX IF NOT EXISTS idx_story_events_story_time ON story_events(story_id, occurred_at);
      CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, entity_id);
      CREATE INDEX IF NOT EXISTS idx_source_fetch_logs_source ON source_fetch_logs(source_id, fetched_at DESC);
    `,
  },
  {
    version: 2,
    name: "002_alert_dedupe_and_open_loops",
    sql: `
      CREATE TABLE IF NOT EXISTS sent_alert_keys (
        alert_key TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        alert_type TEXT NOT NULL,
        sent_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS open_loops (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        condition_text TEXT NOT NULL,
        target_supplier TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        draft_question TEXT,
        resolved_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_open_loops_org_status ON open_loops(organization_id, status);
    `,
  },
];

export function runMigrations(db: DatabaseSync): number {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => r.version));

  let appliedCount = 0;
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
      db.exec("COMMIT");
      appliedCount++;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  return appliedCount;
}

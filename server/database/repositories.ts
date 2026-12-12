import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ArticlePageRecord,
  ArticleRecord,
  AuditLogRecord,
  BriefingRecord,
  ClaimEvidenceRecord,
  ClaimRecord,
  ClaimStatus,
  CorrectionRecord,
  EvidenceLabel,
  FeedbackType,
  OrganizationRecord,
  RecommendedAction,
  RegulatoryItemRecord,
  SourceRecord,
  StoryRecord,
  StoryRelationshipType,
  TopicRecord,
  UserRecord,
} from "../domain/types.js";

export function nowIso(): string {
  return new Date().toISOString();
}

export function createId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

export function appendAuditLog(
  db: DatabaseSync,
  entry: {
    actor: string;
    event_type: string;
    entity_type: string;
    entity_id: string;
    details?: Record<string, unknown>;
    created_at?: string;
  },
): AuditLogRecord {
  const record: AuditLogRecord = {
    id: createId("aud"),
    actor: entry.actor,
    event_type: entry.event_type,
    entity_type: entry.entity_type,
    entity_id: entry.entity_id,
    details_json: JSON.stringify(entry.details ?? {}),
    created_at: entry.created_at ?? nowIso(),
  };
  db.prepare(
    `INSERT INTO audit_log (id, actor, event_type, entity_type, entity_id, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.actor,
    record.event_type,
    record.entity_type,
    record.entity_id,
    record.details_json,
    record.created_at,
  );
  return record;
}

export function upsertUser(db: DatabaseSync, user: Omit<UserRecord, "created_at" | "updated_at"> & { created_at?: string; updated_at?: string }): UserRecord {
  const ts = nowIso();
  const created = user.created_at ?? ts;
  const updated = user.updated_at ?? ts;
  db.prepare(
    `INSERT INTO users (id, name, email, timezone, language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       email = excluded.email,
       timezone = excluded.timezone,
       language = excluded.language,
       updated_at = excluded.updated_at`,
  ).run(user.id, user.name, user.email, user.timezone, user.language, created, updated);
  return db.prepare("SELECT * FROM users WHERE id = ?").get(user.id) as unknown as UserRecord;
}

export function upsertOrganization(
  db: DatabaseSync,
  org: Omit<OrganizationRecord, "created_at" | "updated_at"> & { created_at?: string; updated_at?: string },
): OrganizationRecord {
  const ts = nowIso();
  const created = org.created_at ?? ts;
  const updated = org.updated_at ?? ts;
  db.prepare(
    `INSERT INTO organizations (
       id, user_id, name, industry, description, geography, business_model,
       procurement_profile, customer_segments, competitors_json, suppliers_json,
       strategic_priorities_json, risk_tolerance, relevance_weights_json,
       ignored_topics_json, preferred_briefing_length, is_demo_data, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       industry = excluded.industry,
       description = excluded.description,
       geography = excluded.geography,
       business_model = excluded.business_model,
       procurement_profile = excluded.procurement_profile,
       customer_segments = excluded.customer_segments,
       competitors_json = excluded.competitors_json,
       suppliers_json = excluded.suppliers_json,
       strategic_priorities_json = excluded.strategic_priorities_json,
       risk_tolerance = excluded.risk_tolerance,
       relevance_weights_json = excluded.relevance_weights_json,
       ignored_topics_json = excluded.ignored_topics_json,
       preferred_briefing_length = excluded.preferred_briefing_length,
       updated_at = excluded.updated_at`,
  ).run(
    org.id,
    org.user_id,
    org.name,
    org.industry,
    org.description,
    org.geography,
    org.business_model,
    org.procurement_profile,
    org.customer_segments,
    org.competitors_json,
    org.suppliers_json,
    org.strategic_priorities_json,
    org.risk_tolerance,
    org.relevance_weights_json,
    org.ignored_topics_json,
    org.preferred_briefing_length,
    org.is_demo_data,
    created,
    updated,
  );
  return db.prepare("SELECT * FROM organizations WHERE id = ?").get(org.id) as unknown as OrganizationRecord;
}

export function getOrganization(db: DatabaseSync, orgId: string): OrganizationRecord | null {
  const row = db.prepare("SELECT * FROM organizations WHERE id = ?").get(orgId) as unknown as OrganizationRecord | undefined;
  return row ?? null;
}

export function listOrganizations(db: DatabaseSync): OrganizationRecord[] {
  return db.prepare("SELECT * FROM organizations ORDER BY created_at ASC").all() as unknown as OrganizationRecord[];
}

export function upsertTopic(db: DatabaseSync, topic: TopicRecord): TopicRecord {
  db.prepare(
    `INSERT INTO topics (id, organization_id, name, description, category, keywords_json, priority, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       category = excluded.category,
       keywords_json = excluded.keywords_json,
       priority = excluded.priority,
       is_active = excluded.is_active`,
  ).run(
    topic.id,
    topic.organization_id,
    topic.name,
    topic.description,
    topic.category,
    topic.keywords_json,
    topic.priority,
    topic.is_active,
  );
  return db.prepare("SELECT * FROM topics WHERE id = ?").get(topic.id) as unknown as TopicRecord;
}

export function listTopics(db: DatabaseSync, organizationId: string): TopicRecord[] {
  return db
    .prepare("SELECT * FROM topics WHERE organization_id = ? ORDER BY priority DESC, name ASC")
    .all(organizationId) as unknown as TopicRecord[];
}

export function upsertSource(
  db: DatabaseSync,
  source: Omit<SourceRecord, "created_at" | "updated_at"> & { created_at?: string; updated_at?: string },
): SourceRecord {
  const ts = nowIso();
  db.prepare(
    `INSERT INTO sources (
       id, organization_id, name, source_type, url, feed_url, language,
       source_category, authority_tier, enabled, poll_interval_minutes,
       etag, last_modified, last_cursor, last_attempt_at, last_success_at,
       last_new_item_at, last_error, consecutive_failures, status_mode, is_demo_data,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       source_type = excluded.source_type,
       url = excluded.url,
       feed_url = excluded.feed_url,
       language = excluded.language,
       source_category = excluded.source_category,
       authority_tier = excluded.authority_tier,
       enabled = excluded.enabled,
       poll_interval_minutes = excluded.poll_interval_minutes,
       status_mode = excluded.status_mode,
       updated_at = excluded.updated_at`,
  ).run(
    source.id,
    source.organization_id,
    source.name,
    source.source_type,
    source.url,
    source.feed_url,
    source.language,
    source.source_category,
    source.authority_tier,
    source.enabled,
    source.poll_interval_minutes,
    source.etag,
    source.last_modified,
    source.last_cursor,
    source.last_attempt_at,
    source.last_success_at,
    source.last_new_item_at,
    source.last_error,
    source.consecutive_failures,
    source.status_mode,
    source.is_demo_data,
    source.created_at ?? ts,
    source.updated_at ?? ts,
  );
  return db.prepare("SELECT * FROM sources WHERE id = ?").get(source.id) as unknown as SourceRecord;
}

export function getSource(db: DatabaseSync, sourceId: string): SourceRecord | null {
  const row = db.prepare("SELECT * FROM sources WHERE id = ?").get(sourceId) as unknown as SourceRecord | undefined;
  return row ?? null;
}

export function listSources(db: DatabaseSync, organizationId: string): SourceRecord[] {
  return db
    .prepare("SELECT * FROM sources WHERE organization_id = ? ORDER BY enabled DESC, name ASC")
    .all(organizationId) as unknown as SourceRecord[];
}

export function recordSourceFetchStatus(
  db: DatabaseSync,
  params: {
    sourceId: string;
    runId?: string | null;
    ok: boolean;
    httpStatus?: number | null;
    itemsFound?: number;
    itemsNew?: number;
    errorMessage?: string | null;
    etag?: string | null;
    lastModified?: string | null;
    lastCursor?: string | null;
    durationMs?: number;
    fetchedAt?: string;
  },
): void {
  const ts = params.fetchedAt ?? nowIso();
  const existing = getSource(db, params.sourceId);
  if (!existing) return;

  const consecutiveFailures = params.ok ? 0 : existing.consecutive_failures + 1;
  const lastSuccess = params.ok ? ts : existing.last_success_at;
  const lastNew = params.ok && (params.itemsNew ?? 0) > 0 ? ts : existing.last_new_item_at;
  const lastError = params.ok ? null : (params.errorMessage ?? "Fetch failed");

  db.prepare(
    `UPDATE sources
     SET last_attempt_at = ?,
         last_success_at = ?,
         last_new_item_at = ?,
         last_error = ?,
         consecutive_failures = ?,
         etag = COALESCE(?, etag),
         last_modified = COALESCE(?, last_modified),
         last_cursor = COALESCE(?, last_cursor),
         updated_at = ?
     WHERE id = ?`,
  ).run(
    ts,
    lastSuccess,
    lastNew,
    lastError,
    consecutiveFailures,
    params.etag ?? null,
    params.lastModified ?? null,
    params.lastCursor ?? null,
    ts,
    params.sourceId,
  );

  db.prepare(
    `INSERT INTO source_fetch_logs (id, run_id, source_id, status, http_status, items_found, items_new, error_message, duration_ms, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    createId("sfl"),
    params.runId ?? null,
    params.sourceId,
    params.ok ? "success" : "failed",
    params.httpStatus ?? null,
    params.itemsFound ?? 0,
    params.itemsNew ?? 0,
    params.errorMessage ?? null,
    params.durationMs ?? 0,
    ts,
  );
}

export function findArticleByCanonicalOrHash(
  db: DatabaseSync,
  canonicalUrl: string,
  contentHash: string,
): ArticleRecord | null {
  const byUrl = db.prepare("SELECT * FROM articles WHERE canonical_url = ? LIMIT 1").get(canonicalUrl) as unknown as
    | ArticleRecord
    | undefined;
  if (byUrl) return byUrl;
  const byHash = db.prepare("SELECT * FROM articles WHERE content_hash = ? LIMIT 1").get(contentHash) as unknown as
    | ArticleRecord
    | undefined;
  return byHash ?? null;
}

export function insertArticle(db: DatabaseSync, article: ArticleRecord): ArticleRecord {
  db.prepare(
    `INSERT INTO articles (
       id, source_id, canonical_url, original_url, title, body_text,
       original_language, translated_title, translated_summary, author,
       published_at, first_seen_at, fetched_at, content_hash, title_hash,
       metadata_json, extraction_status, extraction_quality, is_paywalled,
       is_retracted, is_demo_data
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    article.id,
    article.source_id,
    article.canonical_url,
    article.original_url,
    article.title,
    article.body_text,
    article.original_language,
    article.translated_title,
    article.translated_summary,
    article.author,
    article.published_at,
    article.first_seen_at,
    article.fetched_at,
    article.content_hash,
    article.title_hash,
    article.metadata_json,
    article.extraction_status,
    article.extraction_quality,
    article.is_paywalled,
    article.is_retracted,
    article.is_demo_data,
  );
  return db.prepare("SELECT * FROM articles WHERE id = ?").get(article.id) as unknown as ArticleRecord;
}

export function insertArticlePages(db: DatabaseSync, pages: readonly ArticlePageRecord[]): void {
  const stmt = db.prepare(
    `INSERT INTO article_pages (id, article_id, page_number, section_heading, text_content, tables_json, is_ocr, extraction_quality)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(article_id, page_number) DO UPDATE SET
       section_heading = excluded.section_heading,
       text_content = excluded.text_content,
       tables_json = excluded.tables_json,
       is_ocr = excluded.is_ocr,
       extraction_quality = excluded.extraction_quality`,
  );
  for (const p of pages) {
    stmt.run(
      p.id,
      p.article_id,
      p.page_number,
      p.section_heading,
      p.text_content,
      p.tables_json,
      p.is_ocr,
      p.extraction_quality,
    );
  }
}

export function getArticlePages(db: DatabaseSync, articleId: string): ArticlePageRecord[] {
  return db
    .prepare("SELECT * FROM article_pages WHERE article_id = ? ORDER BY page_number ASC")
    .all(articleId) as unknown as ArticlePageRecord[];
}

export function getArticle(db: DatabaseSync, articleId: string): ArticleRecord | null {
  const row = db.prepare("SELECT * FROM articles WHERE id = ?").get(articleId) as unknown as ArticleRecord | undefined;
  return row ?? null;
}

export function listArticlesByOrg(db: DatabaseSync, organizationId: string): Array<ArticleRecord & { source_name: string; source_type: string; authority_tier: string }> {
  return db
    .prepare(
      `SELECT a.*, s.name AS source_name, s.source_type, s.authority_tier
       FROM articles a
       JOIN sources s ON s.id = a.source_id
       WHERE s.organization_id = ?
       ORDER BY COALESCE(a.published_at, a.first_seen_at) DESC`,
    )
    .all(organizationId) as unknown as Array<ArticleRecord & { source_name: string; source_type: string; authority_tier: string }>;
}

export function upsertStory(db: DatabaseSync, story: StoryRecord): StoryRecord {
  db.prepare(
    `INSERT INTO stories (
       id, organization_id, title, canonical_summary, category, status,
       first_seen_at, last_updated_at, relevance_score, relevance_breakdown_json,
       relevance_explanation, evidence_label, evidence_explanation,
       missing_evidence_json, urgency, novelty_score, recommended_action,
       safety_watch, is_demo_data
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       canonical_summary = excluded.canonical_summary,
       category = excluded.category,
       status = excluded.status,
       last_updated_at = excluded.last_updated_at,
       relevance_score = excluded.relevance_score,
       relevance_breakdown_json = excluded.relevance_breakdown_json,
       relevance_explanation = excluded.relevance_explanation,
       evidence_label = excluded.evidence_label,
       evidence_explanation = excluded.evidence_explanation,
       missing_evidence_json = excluded.missing_evidence_json,
       urgency = excluded.urgency,
       novelty_score = excluded.novelty_score,
       recommended_action = excluded.recommended_action,
       safety_watch = excluded.safety_watch`,
  ).run(
    story.id,
    story.organization_id,
    story.title,
    story.canonical_summary,
    story.category,
    story.status,
    story.first_seen_at,
    story.last_updated_at,
    story.relevance_score,
    story.relevance_breakdown_json,
    story.relevance_explanation,
    story.evidence_label,
    story.evidence_explanation,
    story.missing_evidence_json,
    story.urgency,
    story.novelty_score,
    story.recommended_action,
    story.safety_watch,
    story.is_demo_data,
  );
  return db.prepare("SELECT * FROM stories WHERE id = ?").get(story.id) as unknown as StoryRecord;
}

export function linkStoryArticle(
  db: DatabaseSync,
  params: {
    storyId: string;
    articleId: string;
    relationshipType: StoryRelationshipType;
    similarityScore: number;
    rationale: string;
    createdAt?: string;
  },
): void {
  db.prepare(
    `INSERT INTO story_articles (story_id, article_id, relationship_type, similarity_score, rationale, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(story_id, article_id) DO UPDATE SET
       relationship_type = excluded.relationship_type,
       similarity_score = excluded.similarity_score,
       rationale = excluded.rationale`,
  ).run(
    params.storyId,
    params.articleId,
    params.relationshipType,
    params.similarityScore,
    params.rationale,
    params.createdAt ?? nowIso(),
  );
}

export function insertClaim(db: DatabaseSync, claim: ClaimRecord): ClaimRecord {
  db.prepare(
    `INSERT INTO claims (
       id, story_id, claim_text, subject, predicate, claim_type,
       claim_status, value_json, applicability_text, valid_from, valid_to,
       created_at, supersedes_claim_id
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    claim.id,
    claim.story_id,
    claim.claim_text,
    claim.subject,
    claim.predicate,
    claim.claim_type,
    claim.claim_status,
    claim.value_json,
    claim.applicability_text,
    claim.valid_from,
    claim.valid_to,
    claim.created_at,
    claim.supersedes_claim_id,
  );
  return db.prepare("SELECT * FROM claims WHERE id = ?").get(claim.id) as unknown as ClaimRecord;
}

export function updateClaimStatus(db: DatabaseSync, claimId: string, status: ClaimStatus, validTo?: string | null): void {
  db.prepare("UPDATE claims SET claim_status = ?, valid_to = COALESCE(?, valid_to) WHERE id = ?").run(
    status,
    validTo ?? null,
    claimId,
  );
}

export function insertClaimEvidence(db: DatabaseSync, evidence: ClaimEvidenceRecord): ClaimEvidenceRecord {
  db.prepare(
    `INSERT INTO claim_evidence (
       id, claim_id, article_id, quoted_text, page_number, section_heading,
       paragraph_index, evidence_type, source_independence_group, upstream_origin,
       independence_confidence, supports_or_refutes, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    evidence.id,
    evidence.claim_id,
    evidence.article_id,
    evidence.quoted_text,
    evidence.page_number,
    evidence.section_heading,
    evidence.paragraph_index,
    evidence.evidence_type,
    evidence.source_independence_group,
    evidence.upstream_origin,
    evidence.independence_confidence,
    evidence.supports_or_refutes,
    evidence.created_at,
  );
  return db.prepare("SELECT * FROM claim_evidence WHERE id = ?").get(evidence.id) as unknown as ClaimEvidenceRecord;
}

export function appendStoryEvent(
  db: DatabaseSync,
  event: {
    story_id: string;
    event_type: string;
    title: string;
    description: string;
    article_id?: string | null;
    claim_id?: string | null;
    correction_id?: string | null;
    metadata?: Record<string, unknown>;
    occurred_at?: string;
  },
): void {
  db.prepare(
    `INSERT INTO story_events (id, story_id, event_type, title, description, article_id, claim_id, correction_id, metadata_json, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    createId("evt"),
    event.story_id,
    event.event_type,
    event.title,
    event.description,
    event.article_id ?? null,
    event.claim_id ?? null,
    event.correction_id ?? null,
    JSON.stringify(event.metadata ?? {}),
    event.occurred_at ?? nowIso(),
  );
}

export function getStory(db: DatabaseSync, storyId: string): StoryRecord | null {
  const row = db.prepare("SELECT * FROM stories WHERE id = ?").get(storyId) as unknown as StoryRecord | undefined;
  return row ?? null;
}

export function listStories(db: DatabaseSync, organizationId: string): StoryRecord[] {
  return db
    .prepare("SELECT * FROM stories WHERE organization_id = ? ORDER BY relevance_score DESC, last_updated_at DESC")
    .all(organizationId) as unknown as StoryRecord[];
}

export function getStoryDetail(db: DatabaseSync, storyId: string) {
  const story = getStory(db, storyId);
  if (!story) return null;

  const articles = db
    .prepare(
      `SELECT a.*, sa.relationship_type, sa.similarity_score, sa.rationale, s.name AS source_name, s.source_type, s.authority_tier
       FROM story_articles sa
       JOIN articles a ON a.id = sa.article_id
       JOIN sources s ON s.id = a.source_id
       WHERE sa.story_id = ?
       ORDER BY COALESCE(a.published_at, a.first_seen_at) ASC`,
    )
    .all(storyId) as unknown as Array<
    ArticleRecord & {
      relationship_type: string;
      similarity_score: number;
      rationale: string;
      source_name: string;
      source_type: string;
      authority_tier: string;
    }
  >;

  const claims = db
    .prepare("SELECT * FROM claims WHERE story_id = ? ORDER BY created_at ASC")
    .all(storyId) as unknown as ClaimRecord[];

  const evidence = db
    .prepare(
      `SELECT ce.*, a.title AS article_title, a.canonical_url, s.name AS source_name, s.authority_tier
       FROM claim_evidence ce
       JOIN claims c ON c.id = ce.claim_id
       JOIN articles a ON a.id = ce.article_id
       JOIN sources s ON s.id = a.source_id
       WHERE c.story_id = ?
       ORDER BY ce.created_at ASC`,
    )
    .all(storyId) as unknown as Array<
    ClaimEvidenceRecord & {
      article_title: string;
      canonical_url: string;
      source_name: string;
      authority_tier: string;
    }
  >;

  const corrections = db
    .prepare("SELECT * FROM corrections WHERE story_id = ? ORDER BY detected_at ASC")
    .all(storyId) as unknown as CorrectionRecord[];

  const events = db
    .prepare("SELECT * FROM story_events WHERE story_id = ? ORDER BY occurred_at ASC")
    .all(storyId) as unknown as Array<{
    id: string;
    story_id: string;
    event_type: string;
    title: string;
    description: string;
    article_id: string | null;
    claim_id: string | null;
    correction_id: string | null;
    metadata_json: string;
    occurred_at: string;
  }>;

  const regulatoryItems = db
    .prepare("SELECT * FROM regulatory_items WHERE story_id = ? ORDER BY last_verified_at DESC")
    .all(storyId) as unknown as RegulatoryItemRecord[];

  const independenceGroups = Array.from(
    new Set(evidence.map((e) => e.source_independence_group)),
  );

  return {
    story,
    articles,
    claims,
    evidence,
    corrections,
    events,
    regulatoryItems,
    independenceGroupCount: independenceGroups.length,
    independenceGroups,
  };
}

export function insertRegulatoryItem(db: DatabaseSync, item: RegulatoryItemRecord): RegulatoryItemRecord {
  db.prepare(
    `INSERT INTO regulatory_items (
       id, story_id, article_id, issuing_authority, document_type, document_status,
       document_number, title, publication_date, consultation_opening_date,
       effective_date, comment_deadline, comment_deadline_raw, comment_deadline_basis,
       deadline_confidence, applicability, affected_products, affected_geographies,
       affected_entities, exemptions, transition_period, relevant_sections_json,
       extraction_limitations, supersedes_document_id, source_url, last_verified_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       document_type = excluded.document_type,
       document_status = excluded.document_status,
       comment_deadline = excluded.comment_deadline,
       comment_deadline_basis = excluded.comment_deadline_basis,
       deadline_confidence = excluded.deadline_confidence,
       relevant_sections_json = excluded.relevant_sections_json,
       last_verified_at = excluded.last_verified_at`,
  ).run(
    item.id,
    item.story_id,
    item.article_id,
    item.issuing_authority,
    item.document_type,
    item.document_status,
    item.document_number,
    item.title,
    item.publication_date,
    item.consultation_opening_date,
    item.effective_date,
    item.comment_deadline,
    item.comment_deadline_raw,
    item.comment_deadline_basis,
    item.deadline_confidence,
    item.applicability,
    item.affected_products,
    item.affected_geographies,
    item.affected_entities,
    item.exemptions,
    item.transition_period,
    item.relevant_sections_json,
    item.extraction_limitations,
    item.supersedes_document_id,
    item.source_url,
    item.last_verified_at,
  );
  return db.prepare("SELECT * FROM regulatory_items WHERE id = ?").get(item.id) as unknown as RegulatoryItemRecord;
}

export function listRegulatoryItems(db: DatabaseSync, organizationId: string): RegulatoryItemRecord[] {
  return db
    .prepare(
      `SELECT ri.*
       FROM regulatory_items ri
       JOIN stories s ON s.id = ri.story_id
       WHERE s.organization_id = ?
       ORDER BY COALESCE(ri.comment_deadline, ri.effective_date, ri.last_verified_at) ASC`,
    )
    .all(organizationId) as unknown as RegulatoryItemRecord[];
}

export function insertBriefing(db: DatabaseSync, briefing: BriefingRecord): BriefingRecord {
  db.prepare(
    `INSERT INTO briefings (
       id, organization_id, version, period_start, period_end, generated_at,
       status, content_json, supersedes_briefing_id, amendment_note
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    briefing.id,
    briefing.organization_id,
    briefing.version,
    briefing.period_start,
    briefing.period_end,
    briefing.generated_at,
    briefing.status,
    briefing.content_json,
    briefing.supersedes_briefing_id,
    briefing.amendment_note,
  );
  return db.prepare("SELECT * FROM briefings WHERE id = ?").get(briefing.id) as unknown as BriefingRecord;
}

export function listBriefings(db: DatabaseSync, organizationId: string): BriefingRecord[] {
  return db
    .prepare("SELECT * FROM briefings WHERE organization_id = ? ORDER BY version DESC, generated_at DESC")
    .all(organizationId) as unknown as BriefingRecord[];
}

export function insertCorrection(db: DatabaseSync, correction: CorrectionRecord): CorrectionRecord {
  db.prepare(
    `INSERT INTO corrections (
       id, story_id, correcting_article_id, original_article_id, old_claim_id,
       new_claim_id, correction_type, change_summary, old_value_json, new_value_json,
       detected_at, review_status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    correction.id,
    correction.story_id,
    correction.correcting_article_id,
    correction.original_article_id,
    correction.old_claim_id,
    correction.new_claim_id,
    correction.correction_type,
    correction.change_summary,
    correction.old_value_json,
    correction.new_value_json,
    correction.detected_at,
    correction.review_status,
  );
  return db.prepare("SELECT * FROM corrections WHERE id = ?").get(correction.id) as unknown as CorrectionRecord;
}

export function recordFeedbackEntry(
  db: DatabaseSync,
  params: {
    userId: string;
    storyId: string;
    feedbackType: FeedbackType;
    reason?: string | null;
    preferenceDelta: Record<string, unknown>;
  },
): string {
  const id = createId("fb");
  const ts = nowIso();
  db.prepare(
    `INSERT INTO user_feedback (id, user_id, story_id, feedback_type, reason, preference_delta_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, params.userId, params.storyId, params.feedbackType, params.reason ?? null, JSON.stringify(params.preferenceDelta), ts);
  return id;
}

export function listAuditLogs(db: DatabaseSync, limit = 100): AuditLogRecord[] {
  return db.prepare("SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?").all(limit) as unknown as AuditLogRecord[];
}

export function updateStoryAssessment(
  db: DatabaseSync,
  params: {
    storyId: string;
    relevanceScore: number;
    relevanceBreakdown: Record<string, number>;
    relevanceExplanation: string;
    evidenceLabel: EvidenceLabel;
    evidenceExplanation: string;
    missingEvidence: string[];
    recommendedAction: RecommendedAction;
    status?: string;
    safetyWatch?: number;
    lastUpdatedAt?: string;
  },
): void {
  db.prepare(
    `UPDATE stories
     SET relevance_score = ?,
         relevance_breakdown_json = ?,
         relevance_explanation = ?,
         evidence_label = ?,
         evidence_explanation = ?,
         missing_evidence_json = ?,
         recommended_action = ?,
         status = COALESCE(?, status),
         safety_watch = COALESCE(?, safety_watch),
         last_updated_at = COALESCE(?, last_updated_at)
     WHERE id = ?`,
  ).run(
    params.relevanceScore,
    JSON.stringify(params.relevanceBreakdown),
    params.relevanceExplanation,
    params.evidenceLabel,
    params.evidenceExplanation,
    JSON.stringify(params.missingEvidence),
    params.recommendedAction,
    params.status ?? null,
    params.safetyWatch ?? null,
    params.lastUpdatedAt ?? null,
    params.storyId,
  );
}

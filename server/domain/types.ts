import { z } from "zod";

export const ClaimStatusSchema = z.enum([
  "confirmed_by_primary_source",
  "independently_corroborated",
  "reported",
  "attributed",
  "company_claim",
  "unverified",
  "disputed",
  "corrected",
  "retracted",
  "superseded",
  "unknown",
]);
export type ClaimStatus = z.infer<typeof ClaimStatusSchema>;

export const EvidenceLabelSchema = z.enum([
  "High",
  "Moderate",
  "Low",
  "Unverified",
  "Disputed",
]);
export type EvidenceLabel = z.infer<typeof EvidenceLabelSchema>;

export const StoryRelationshipTypeSchema = z.enum([
  "initial_report",
  "corroboration",
  "repetition",
  "correction",
  "contradiction",
  "background",
  "response",
  "update",
]);
export type StoryRelationshipType = z.infer<typeof StoryRelationshipTypeSchema>;

export const RegulatoryDocumentTypeSchema = z.enum([
  "draft",
  "consultation",
  "final_notification",
  "standard",
  "amendment",
  "corrigendum",
  "circular",
  "guideline",
  "press_release",
  "explanatory_note",
  "withdrawn_superseded",
  "unknown",
]);
export type RegulatoryDocumentType = z.infer<typeof RegulatoryDocumentTypeSchema>;

export const RecommendedActionSchema = z.enum([
  "verify with supplier",
  "ask procurement",
  "review affected product",
  "consult compliance",
  "monitor next notification",
  "request test data",
  "investigate competitor",
  "no action now",
  "escalate for human review",
]);
export type RecommendedAction = z.infer<typeof RecommendedActionSchema>;

export const FeedbackTypeSchema = z.enum([
  "more_like_this",
  "less_like_this",
  "irrelevant",
  "important",
  "already_known",
  "watch",
  "dismiss",
]);
export type FeedbackType = z.infer<typeof FeedbackTypeSchema>;

export const AuthorityTierSchema = z.enum([
  "official_government",
  "company_filing",
  "named_reporting",
  "specialist_trade",
  "analyst_expert",
  "community_social",
  "anonymous",
]);
export type AuthorityTier = z.infer<typeof AuthorityTierSchema>;

export const RelevanceWeightsSchema = z.object({
  business_relevance: z.number().min(0).max(100).default(25),
  financial_impact: z.number().min(0).max(100).default(20),
  urgency: z.number().min(0).max(100).default(15),
  strategic_significance: z.number().min(0).max(100).default(15),
  safety_compliance: z.number().min(0).max(100).default(15),
  novelty: z.number().min(0).max(100).default(10),
});
export type RelevanceWeights = z.infer<typeof RelevanceWeightsSchema>;

export const DEFAULT_RELEVANCE_WEIGHTS: RelevanceWeights = {
  business_relevance: 25,
  financial_impact: 20,
  urgency: 15,
  strategic_significance: 15,
  safety_compliance: 15,
  novelty: 10,
};

export interface UserRecord {
  id: string;
  name: string;
  email: string | null;
  timezone: string;
  language: string;
  created_at: string;
  updated_at: string;
}

export interface OrganizationRecord {
  id: string;
  user_id: string;
  name: string;
  industry: string;
  description: string;
  geography: string;
  business_model: string;
  procurement_profile: string;
  customer_segments: string;
  competitors_json: string;
  suppliers_json: string;
  strategic_priorities_json: string;
  risk_tolerance: string;
  relevance_weights_json: string;
  ignored_topics_json: string;
  preferred_briefing_length: string;
  is_demo_data: number;
  created_at: string;
  updated_at: string;
}

export interface TopicRecord {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  category: string;
  keywords_json: string;
  priority: number;
  is_active: number;
}

export interface SourceRecord {
  id: string;
  organization_id: string;
  name: string;
  source_type: string;
  url: string;
  feed_url: string | null;
  language: string;
  source_category: string;
  authority_tier: string;
  enabled: number;
  poll_interval_minutes: number;
  etag: string | null;
  last_modified: string | null;
  last_cursor: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_new_item_at: string | null;
  last_error: string | null;
  consecutive_failures: number;
  status_mode: string;
  is_demo_data: number;
  created_at: string;
  updated_at: string;
}

export interface ArticleRecord {
  id: string;
  source_id: string;
  canonical_url: string;
  original_url: string;
  title: string;
  body_text: string;
  original_language: string;
  translated_title: string | null;
  translated_summary: string | null;
  author: string | null;
  published_at: string | null;
  first_seen_at: string;
  fetched_at: string;
  content_hash: string;
  title_hash: string;
  metadata_json: string;
  extraction_status: string;
  extraction_quality: string;
  is_paywalled: number;
  is_retracted: number;
  is_demo_data: number;
}

export interface ArticlePageRecord {
  id: string;
  article_id: string;
  page_number: number;
  section_heading: string | null;
  text_content: string;
  tables_json: string | null;
  is_ocr: number;
  extraction_quality: string;
}

export interface StoryRecord {
  id: string;
  organization_id: string;
  title: string;
  canonical_summary: string;
  category: string;
  status: string;
  first_seen_at: string;
  last_updated_at: string;
  relevance_score: number;
  relevance_breakdown_json: string;
  relevance_explanation: string;
  evidence_label: EvidenceLabel;
  evidence_explanation: string;
  missing_evidence_json: string;
  urgency: string;
  novelty_score: number;
  recommended_action: RecommendedAction;
  safety_watch: number;
  is_demo_data: number;
}

export interface ClaimRecord {
  id: string;
  story_id: string;
  claim_text: string;
  subject: string;
  predicate: string;
  claim_type: string;
  claim_status: ClaimStatus;
  value_json: string;
  applicability_text: string | null;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
  supersedes_claim_id: string | null;
}

export interface ClaimEvidenceRecord {
  id: string;
  claim_id: string;
  article_id: string;
  quoted_text: string;
  page_number: number | null;
  section_heading: string | null;
  paragraph_index: number | null;
  evidence_type: string;
  source_independence_group: string;
  upstream_origin: string | null;
  independence_confidence: string;
  supports_or_refutes: string;
  created_at: string;
}

export interface CorrectionRecord {
  id: string;
  story_id: string;
  correcting_article_id: string;
  original_article_id: string | null;
  old_claim_id: string;
  new_claim_id: string;
  correction_type: string;
  change_summary: string;
  old_value_json: string;
  new_value_json: string;
  detected_at: string;
  review_status: string;
}

export interface RegulatoryItemRecord {
  id: string;
  story_id: string;
  article_id: string;
  issuing_authority: string;
  document_type: RegulatoryDocumentType;
  document_status: string;
  document_number: string | null;
  title: string;
  publication_date: string | null;
  consultation_opening_date: string | null;
  effective_date: string | null;
  comment_deadline: string | null;
  comment_deadline_raw: string | null;
  comment_deadline_basis: string | null;
  deadline_confidence: string;
  applicability: string;
  affected_products: string;
  affected_geographies: string;
  affected_entities: string;
  exemptions: string | null;
  transition_period: string | null;
  relevant_sections_json: string;
  extraction_limitations: string | null;
  supersedes_document_id: string | null;
  source_url: string;
  last_verified_at: string;
}

export interface BriefingRecord {
  id: string;
  organization_id: string;
  version: number;
  period_start: string;
  period_end: string;
  generated_at: string;
  status: string;
  content_json: string;
  supersedes_briefing_id: string | null;
  amendment_note: string | null;
}

export interface AuditLogRecord {
  id: string;
  actor: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  details_json: string;
  created_at: string;
}

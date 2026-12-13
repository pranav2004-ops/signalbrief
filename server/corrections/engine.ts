import type { DatabaseSync } from "node:sqlite";
import { withTransaction } from "../database/connection.js";
import {
  appendAuditLog,
  appendStoryEvent,
  createId,
  getOrganization,
  getStoryDetail,
  insertClaim,
  insertClaimEvidence,
  insertCorrection,
  linkStoryArticle,
  listStories,
  nowIso,
  recordFeedbackEntry,
  updateClaimStatus,
  updateStoryAssessment,
  upsertTopic,
} from "../database/repositories.js";
import type {
  ArticleRecord,
  ClaimRecord,
  FeedbackType,
  OrganizationRecord,
} from "../domain/types.js";
import { extractClaimsFromArticle } from "../claims/extractor.js";
import { assessStoryEvidence, formatWhatWouldChangeThis } from "../verification/verifier.js";
import { calculateBusinessRelevance, parseRelevanceWeights } from "../ranking/scorer.js";

export interface CorrectionApplicationResult {
  readonly applied: boolean;
  readonly duplicateSkipped: boolean;
  readonly correctionId?: string;
  readonly oldClaimId?: string;
  readonly newClaimId?: string;
  readonly amendedBriefingId?: string;
  readonly changeSummary: string;
}

export function applyCorrectionTransaction(
  db: DatabaseSync,
  params: {
    storyId: string;
    correctingArticle: ArticleRecord;
    correctionType?: "numerical_revision" | "applicability_restriction" | "retraction" | "inaccessible_source" | "conflicting_primary";
    inaccessibleReason?: string;
  },
): CorrectionApplicationResult {
  return withTransaction(db, () => {
    const detail = getStoryDetail(db, params.storyId);
    if (!detail) {
      throw new Error(`Story not found: ${params.storyId}`);
    }

    // Idempotency check: prevent duplicate correction application for same correcting article
    const existingCorr = db
      .prepare("SELECT * FROM corrections WHERE story_id = ? AND correcting_article_id = ? LIMIT 1")
      .get(params.storyId, params.correctingArticle.id) as unknown as { id: string; change_summary: string } | undefined;

    if (existingCorr) {
      return {
        applied: false,
        duplicateSkipped: true,
        correctionId: existingCorr.id,
        changeSummary: existingCorr.change_summary,
      };
    }

    const ts = params.correctingArticle.published_at ?? nowIso();
    const activeClaims = detail.claims.filter(
      (c) => c.claim_status !== "superseded" && c.claim_status !== "retracted",
    );
    const oldClaim: ClaimRecord | undefined = activeClaims[activeClaims.length - 1] ?? detail.claims[detail.claims.length - 1];

    if (!oldClaim) {
      throw new Error(`Story ${params.storyId} has no prior claim to supersede`);
    }

    linkStoryArticle(db, {
      storyId: params.storyId,
      articleId: params.correctingArticle.id,
      relationshipType: "correction",
      similarityScore: 0.98,
      rationale: "Correcting notice linked to existing story",
      createdAt: ts,
    });

    // Handle inaccessible correction source cleanly without fabricating replacement
    if (params.correctionType === "inaccessible_source" || params.correctingArticle.extraction_status === "paywalled") {
      updateClaimStatus(db, oldClaim.id, "disputed");
      const placeholderClaim = insertClaim(db, {
        id: createId("clm"),
        story_id: params.storyId,
        claim_text: `Correction referenced at ${params.correctingArticle.canonical_url}, but source content is inaccessible (${params.inaccessibleReason ?? "paywalled/restricted"}).`,
        subject: oldClaim.subject,
        predicate: oldClaim.predicate,
        claim_type: oldClaim.claim_type,
        claim_status: "unknown",
        value_json: JSON.stringify({ inaccessible: true }),
        applicability_text: "Unverified due to inaccessible correction source",
        valid_from: ts,
        valid_to: null,
        created_at: ts,
        supersedes_claim_id: oldClaim.id,
      });

      const corr = insertCorrection(db, {
        id: createId("cor"),
        story_id: params.storyId,
        correcting_article_id: params.correctingArticle.id,
        original_article_id: detail.articles[0]?.id ?? null,
        old_claim_id: oldClaim.id,
        new_claim_id: placeholderClaim.id,
        correction_type: "inaccessible_source",
        change_summary: "Correction source is inaccessible; prior claim marked disputed until authorised text is supplied.",
        old_value_json: oldClaim.value_json,
        new_value_json: placeholderClaim.value_json,
        detected_at: ts,
        review_status: "needs_review",
      });

      appendStoryEvent(db, {
        story_id: params.storyId,
        event_type: "correction_inaccessible",
        title: "Correction detected but source inaccessible",
        description: corr.change_summary,
        article_id: params.correctingArticle.id,
        claim_id: placeholderClaim.id,
        correction_id: corr.id,
        occurred_at: ts,
      });

      updateStoryAssessment(db, {
        storyId: params.storyId,
        relevanceScore: detail.story.relevance_score,
        relevanceBreakdown: JSON.parse(detail.story.relevance_breakdown_json) as Record<string, number>,
        relevanceExplanation: detail.story.relevance_explanation,
        evidenceLabel: "Disputed",
        evidenceExplanation: "A correction notice was detected, but the source could not be accessed without bypassing restrictions.",
        missingEvidence: ["Authorised copy of correcting notice"],
        recommendedAction: "verify with supplier",
        status: "needs_review",
        lastUpdatedAt: ts,
      });

      return {
        applied: true,
        duplicateSkipped: false,
        correctionId: corr.id,
        oldClaimId: oldClaim.id,
        newClaimId: placeholderClaim.id,
        changeSummary: corr.change_summary,
      };
    }

    // Retraction handling
    const isRetraction =
      params.correctionType === "retraction" ||
      /\b(retract|retracted|retraction|withdrawn|cancelled in full)\b/i.test(
        `${params.correctingArticle.title}\n${params.correctingArticle.body_text}`,
      );

    if (isRetraction) {
      updateClaimStatus(db, oldClaim.id, "retracted", ts);
      const retractClaim = insertClaim(db, {
        id: createId("clm"),
        story_id: params.storyId,
        claim_text: `RETRACTED: ${params.correctingArticle.title}`,
        subject: oldClaim.subject,
        predicate: oldClaim.predicate,
        claim_type: "retraction",
        claim_status: "retracted",
        value_json: JSON.stringify({ retracted: true }),
        applicability_text: "Prior claim withdrawn/retracted",
        valid_from: ts,
        valid_to: ts,
        created_at: ts,
        supersedes_claim_id: oldClaim.id,
      });
      insertClaimEvidence(db, {
        id: createId("ev"),
        claim_id: retractClaim.id,
        article_id: params.correctingArticle.id,
        quoted_text: params.correctingArticle.body_text.slice(0, 260),
        page_number: null,
        section_heading: null,
        paragraph_index: 0,
        evidence_type: "retraction_notice",
        source_independence_group: `lineage_retract_${params.correctingArticle.id}`,
        upstream_origin: "retraction_notice",
        independence_confidence: "confirmed",
        supports_or_refutes: "refutes",
        created_at: ts,
      });

      const corr = insertCorrection(db, {
        id: createId("cor"),
        story_id: params.storyId,
        correcting_article_id: params.correctingArticle.id,
        original_article_id: detail.articles[0]?.id ?? null,
        old_claim_id: oldClaim.id,
        new_claim_id: retractClaim.id,
        correction_type: "retraction",
        change_summary: `Prior claim retracted: "${oldClaim.claim_text}"`,
        old_value_json: oldClaim.value_json,
        new_value_json: retractClaim.value_json,
        detected_at: ts,
        review_status: "applied",
      });

      db.prepare("UPDATE articles SET is_retracted = 1 WHERE id = ?").run(params.correctingArticle.id);
      appendStoryEvent(db, {
        story_id: params.storyId,
        event_type: "claim_retracted",
        title: "Prior claim retracted",
        description: corr.change_summary,
        article_id: params.correctingArticle.id,
        claim_id: retractClaim.id,
        correction_id: corr.id,
        occurred_at: ts,
      });

      updateStoryAssessment(db, {
        storyId: params.storyId,
        relevanceScore: 35,
        relevanceBreakdown: JSON.parse(detail.story.relevance_breakdown_json) as Record<string, number>,
        relevanceExplanation: "Story retracted; retained in audit history.",
        evidenceLabel: "Disputed",
        evidenceExplanation: "Original report has been retracted.",
        missingEvidence: [],
        recommendedAction: "no action now",
        status: "retracted",
        lastUpdatedAt: ts,
      });

      return {
        applied: true,
        duplicateSkipped: false,
        correctionId: corr.id,
        oldClaimId: oldClaim.id,
        newClaimId: retractClaim.id,
        changeSummary: corr.change_summary,
      };
    }

    // Extract revised claim from correcting article
    const extracted = extractClaimsFromArticle(params.correctingArticle);
    const primaryRev = extracted[0]!;

    // Supersede ALL active prior claims on this story (e.g. both morning Voltara 8% reports)
    for (const c of activeClaims) {
      updateClaimStatus(db, c.id, "superseded", ts);
    }

    const newClaim = insertClaim(db, {
      id: createId("clm"),
      story_id: params.storyId,
      claim_text: primaryRev.claimText,
      subject: primaryRev.subject,
      predicate: primaryRev.predicate,
      claim_type: primaryRev.claimType,
      claim_status: params.correctionType === "conflicting_primary" ? "disputed" : "corrected",
      value_json: JSON.stringify(primaryRev.value),
      applicability_text: primaryRev.applicabilityText,
      valid_from: primaryRev.validFrom ?? ts,
      valid_to: null,
      created_at: ts,
      supersedes_claim_id: oldClaim.id,
    });

    insertClaimEvidence(db, {
      id: createId("ev"),
      claim_id: newClaim.id,
      article_id: params.correctingArticle.id,
      quoted_text: primaryRev.quotedText,
      page_number: primaryRev.pageNumber,
      section_heading: primaryRev.sectionHeading,
      paragraph_index: primaryRev.paragraphIndex,
      evidence_type: primaryRev.evidenceType,
      source_independence_group: primaryRev.sourceIndependenceGroup,
      upstream_origin: primaryRev.upstreamOrigin,
      independence_confidence: primaryRev.independenceConfidence,
      supports_or_refutes: "supports",
      created_at: ts,
    });

    const changeSummary =
      primaryRev.value.percentage !== undefined
        ? `Superseded prior claim (${oldClaim.claim_text}) with revised figure: ${primaryRev.value.percentage}% (${primaryRev.applicabilityText ?? "see notice"}).`
        : `Corrected prior claim: ${primaryRev.claimText}`;

    const corr = insertCorrection(db, {
      id: createId("cor"),
      story_id: params.storyId,
      correcting_article_id: params.correctingArticle.id,
      original_article_id: detail.articles[0]?.id ?? null,
      old_claim_id: oldClaim.id,
      new_claim_id: newClaim.id,
      correction_type: params.correctionType ?? "numerical_revision",
      change_summary: changeSummary,
      old_value_json: oldClaim.value_json,
      new_value_json: newClaim.value_json,
      detected_at: ts,
      review_status: params.correctionType === "conflicting_primary" ? "needs_review" : "applied",
    });

    appendStoryEvent(db, {
      story_id: params.storyId,
      event_type: "correction_applied",
      title: "Correction superseded prior claim",
      description: changeSummary,
      article_id: params.correctingArticle.id,
      claim_id: newClaim.id,
      correction_id: corr.id,
      metadata: {
        oldClaimId: oldClaim.id,
        newClaimId: newClaim.id,
        oldValue: oldClaim.value_json,
        newValue: newClaim.value_json,
      },
      occurred_at: ts,
    });

    // Reassess evidence and relevance with updated claims
    const updatedDetail = getStoryDetail(db, params.storyId)!;
    const evidenceAssess = assessStoryEvidence({
      claims: updatedDetail.claims,
      evidence: updatedDetail.evidence,
      headlineMismatches: [],
      extractionQualities: updatedDetail.articles.map((a) => a.extraction_quality),
    });

    const org = getOrganization(db, detail.story.organization_id)!;
    const relevance = calculateBusinessRelevance({
      org,
      storyText: `${detail.story.title}\n${params.correctingArticle.title}\n${params.correctingArticle.body_text}`,
      category: detail.story.category,
      claims: updatedDetail.claims,
      evidenceLabel: params.correctionType === "conflicting_primary" ? "Disputed" : evidenceAssess.label,
    });

    // Update story title/summary cleanly while keeping history intact
    const updatedSummary = `${newClaim.claim_text} Previous claim (${oldClaim.claim_text}) is retained as superseded in the story timeline.`;
    db.prepare(
      `UPDATE stories
       SET canonical_summary = ?, status = ?, last_updated_at = ?
       WHERE id = ?`,
    ).run(
      updatedSummary,
      params.correctionType === "conflicting_primary" ? "needs_review" : "corrected",
      ts,
      params.storyId,
    );

    updateStoryAssessment(db, {
      storyId: params.storyId,
      relevanceScore: relevance.totalScore,
      relevanceBreakdown: relevance.breakdown,
      relevanceExplanation: relevance.explanation,
      evidenceLabel: params.correctionType === "conflicting_primary" ? "Disputed" : evidenceAssess.label,
      evidenceExplanation: evidenceAssess.explanation,
      missingEvidence: evidenceAssess.missingEvidence,
      recommendedAction: relevance.recommendedAction,
      status: params.correctionType === "conflicting_primary" ? "needs_review" : "corrected",
      lastUpdatedAt: ts,
    });

    const resolvedEvLabel = params.correctionType === "conflicting_primary" ? "Disputed" : evidenceAssess.label;
    syncStoryOpenLoop(db, {
      organizationId: detail.story.organization_id,
      storyId: params.storyId,
      storyTitle: detail.story.title,
      targetSupplier: newClaim.subject,
      conditionText: formatWhatWouldChangeThis({
        evidenceLabel: resolvedEvLabel,
        missingEvidence: evidenceAssess.missingEvidence,
        subject: newClaim.subject,
      }),
      evidenceLabel: resolvedEvLabel,
    });

    // Visible correction notification in outbox (requires human approval for external send, shown in UI immediately)
    db.prepare(
      `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
       VALUES (?, ?, ?, NULL, 'in_app_alert', 'Rohan Mehta', ?, ?, 'pending_approval', ?, ?, ?)`,
    ).run(
      createId("notif"),
      detail.story.organization_id,
      params.storyId,
      `Correction Alert: ${detail.story.title}`,
      changeSummary,
      JSON.stringify({ requiresExternalApproval: true, correctionId: corr.id }),
      ts,
      ts,
    );

    // Forwarded-correction check: alert ONLY for shares forwarded to OTHER people (never own digests / chat IDs)
    const ownerChatId = process.env.TELEGRAM_CHAT_ID?.trim() || "";
    const priorExternalShares = db
      .prepare(
        `SELECT id, channel, recipient, subject, status, briefing_id, story_id, approval_metadata_json
         FROM notification_outbox
         WHERE organization_id = ?
           AND channel IN ('email_ceo_digest', 'slack_digest', 'slack_channel', 'email', 'slack', 'webhook')
           AND status IN ('approved', 'approved_local_simulated', 'approved_simulated_send', 'sent', 'pending_approval')`,
      )
      .all(detail.story.organization_id) as unknown as Array<{
      id: string;
      channel: string;
      recipient: string;
      subject: string;
      status: string;
      briefing_id: string | null;
      story_id: string | null;
      approval_metadata_json: string;
    }>;

    for (const share of priorExternalShares) {
      const rec = share.recipient.trim();
      if (
        !rec ||
        /^\d+$/.test(rec) ||
        (ownerChatId && rec === ownerChatId) ||
        rec.toLowerCase().includes("unconfigured") ||
        rec.toLowerCase() === "rohan mehta"
      ) {
        continue;
      }
      let referencesStory = share.story_id === params.storyId || share.approval_metadata_json.includes(params.storyId);
      if (!referencesStory && share.briefing_id) {
        const bRow = db
          .prepare("SELECT content_json FROM briefings WHERE id = ?")
          .get(share.briefing_id) as { content_json?: string } | undefined;
        if (bRow?.content_json?.includes(params.storyId)) {
          referencesStory = true;
        }
      }
      if (referencesStory) {
        const alreadyWarned = db
          .prepare(
            `SELECT id FROM notification_outbox
             WHERE organization_id = ? AND story_id = ? AND channel = 'forwarded_correction_alert'
               AND approval_metadata_json LIKE ? LIMIT 1`,
          )
          .get(detail.story.organization_id, params.storyId, `%${share.id}%`);
        if (!alreadyWarned) {
          const draftFollowUpNote = [
            `Subject: CORRECTION to earlier note — ${detail.story.title}`,
            `Hi ${share.recipient},`,
            `Earlier we shared: "${oldClaim.claim_text}".`,
            `Update: ${newClaim.claim_text}`,
            `Summary: ${changeSummary}`,
            `Please treat the earlier figure as superseded pending direct commercial confirmation.`,
          ].join("\n");
          db.prepare(
            `INSERT INTO notification_outbox (id, organization_id, story_id, briefing_id, channel, recipient, subject, body, status, approval_metadata_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'forwarded_correction_alert', ?, ?, ?, 'pending_approval', ?, ?, ?)`,
          ).run(
            createId("notif"),
            detail.story.organization_id,
            params.storyId,
            share.briefing_id,
            share.recipient,
            `Forwarded Correction Alert: Update needed for "${share.subject}"`,
            `You previously shared/queued "${oldClaim.claim_text}" to ${share.recipient} (${share.channel}, status: ${share.status}). New correction supersedes that figure: "${newClaim.claim_text}".\n\nSuggested follow-up note:\n${draftFollowUpNote}`,
            JSON.stringify({
              priorOutboxId: share.id,
              correctionId: corr.id,
              requiresExternalApproval: true,
              draftFollowUpNote,
            }),
            ts,
            ts,
          );
        }
      }
    }

    // If an earlier briefing already exists, preserve it and stamp an amendment notice (never rewrite!)
    const latestBriefing = db
      .prepare("SELECT * FROM briefings WHERE organization_id = ? ORDER BY version DESC LIMIT 1")
      .get(detail.story.organization_id) as unknown as { id: string; version: number; status: string } | undefined;

    if (latestBriefing) {
      db.prepare(
        `UPDATE briefings
         SET status = 'amended',
             amendment_note = ?
         WHERE id = ?`,
      ).run(`Correction received after this briefing: ${changeSummary}`, latestBriefing.id);
    }

    appendAuditLog(db, {
      actor: "corrections:engine",
      event_type: "correction_propagated",
      entity_type: "correction",
      entity_id: corr.id,
      details: { storyId: params.storyId, oldClaimId: oldClaim.id, newClaimId: newClaim.id },
      created_at: ts,
    });

    return {
      applied: true,
      duplicateSkipped: false,
      correctionId: corr.id,
      oldClaimId: oldClaim.id,
      newClaimId: newClaim.id,
      amendedBriefingId: latestBriefing?.id,
      changeSummary,
    };
  });
}

export function applyUserFeedback(
  db: DatabaseSync,
  params: {
    userId: string;
    organizationId: string;
    storyId: string;
    feedbackType: FeedbackType;
    reason?: string;
  },
): { feedbackId: string; changesApplied: string[]; newRelevanceScore: number } {
  return withTransaction(db, () => {
    const detail = getStoryDetail(db, params.storyId);
    const org = getOrganization(db, params.organizationId);
    if (!detail || !org) {
      throw new Error("Story or organization not found");
    }

    const weights = parseRelevanceWeights(org.relevance_weights_json);
    const changesApplied: string[] = [];
    const delta: Record<string, unknown> = { feedbackType: params.feedbackType };

    // Transparently update matching topic priority or watchlist
    const topics = db
      .prepare("SELECT * FROM topics WHERE organization_id = ?")
      .all(params.organizationId) as unknown as Array<{
      id: string;
      name: string;
      category: string;
      description: string;
      keywords_json: string;
      priority: number;
      is_active: number;
    }>;

    const matchingTopic = topics.find((t) => t.category === detail.story.category) ?? topics[0];

    if (params.feedbackType === "more_like_this" || params.feedbackType === "important") {
      if (matchingTopic) {
        const nextPriority = Number(Math.min(2.5, matchingTopic.priority + 0.2).toFixed(2));
        upsertTopic(db, { ...matchingTopic, organization_id: params.organizationId, priority: nextPriority });
        changesApplied.push(`Topic "${matchingTopic.name}" priority increased from ${matchingTopic.priority} to ${nextPriority}.`);
        delta.topicPriority = { topic: matchingTopic.name, from: matchingTopic.priority, to: nextPriority };
      }
      if (params.feedbackType === "important") {
        const nextStrat = Math.min(35, weights.strategic_significance + 2);
        delta.weightShift = { strategic_significance: nextStrat };
        db.prepare("UPDATE organizations SET relevance_weights_json = ?, updated_at = ? WHERE id = ?").run(
          JSON.stringify({ ...weights, strategic_significance: nextStrat }),
          nowIso(),
          org.id,
        );
        changesApplied.push(`Strategic significance weight adjusted from ${weights.strategic_significance} to ${nextStrat}.`);
      }
    } else if (params.feedbackType === "less_like_this" || params.feedbackType === "irrelevant") {
      if (matchingTopic) {
        const nextPriority = Number(Math.max(0.4, matchingTopic.priority - 0.25).toFixed(2));
        upsertTopic(db, { ...matchingTopic, organization_id: params.organizationId, priority: nextPriority });
        changesApplied.push(`Topic "${matchingTopic.name}" priority lowered from ${matchingTopic.priority} to ${nextPriority}.`);
        delta.topicPriority = { topic: matchingTopic.name, from: matchingTopic.priority, to: nextPriority };
      }
    } else if (params.feedbackType === "watch") {
      db.prepare(
        `INSERT INTO watchlist (id, organization_id, story_id, topic_name, reason, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'watching', ?)`,
      ).run(createId("wl"), params.organizationId, params.storyId, detail.story.title, params.reason ?? "User marked Watch", nowIso());
      changesApplied.push(`Added "${detail.story.title}" to active Watchlist.`);
    } else if (params.feedbackType === "already_known") {
      changesApplied.push("Marked story as already known; novelty & priority reduced for future digests.");
    } else if (params.feedbackType === "dismiss") {
      changesApplied.push("Dismissed story from priority brief; retained in searchable archive.");
    }

    const feedbackId = recordFeedbackEntry(db, {
      userId: params.userId,
      storyId: params.storyId,
      feedbackType: params.feedbackType,
      reason: params.reason,
      preferenceDelta: delta,
    });

    const refreshedOrg = getOrganization(db, params.organizationId) as OrganizationRecord;
    const topicBoost = matchingTopic ? (topics.find((t) => t.id === matchingTopic.id)?.priority ?? 1.0) : 1.0;

    const rescored = calculateBusinessRelevance({
      org: refreshedOrg,
      storyText: `${detail.story.title}\n${detail.story.canonical_summary}`,
      category: detail.story.category,
      claims: detail.claims,
      evidenceLabel: detail.story.evidence_label,
      topicBoost: Math.min(1.25, Math.max(0.65, topicBoost / 1.2)),
      isAlreadyKnown: params.feedbackType === "already_known",
      isDismissed: params.feedbackType === "dismiss",
    });

    updateStoryAssessment(db, {
      storyId: params.storyId,
      relevanceScore: rescored.totalScore,
      relevanceBreakdown: rescored.breakdown,
      relevanceExplanation: rescored.explanation,
      evidenceLabel: detail.story.evidence_label,
      evidenceExplanation: detail.story.evidence_explanation,
      missingEvidence: JSON.parse(detail.story.missing_evidence_json) as string[],
      recommendedAction: rescored.recommendedAction,
      status: params.feedbackType === "dismiss" ? "resolved" : undefined,
    });

    appendAuditLog(db, {
      actor: `user:${params.userId}`,
      event_type: "user_feedback_recorded",
      entity_type: "story",
      entity_id: params.storyId,
      details: { feedbackType: params.feedbackType, changesApplied },
    });

    return { feedbackId, changesApplied, newRelevanceScore: rescored.totalScore };
  });
}

export function rescoreOrganizationStories(
  db: DatabaseSync,
  organizationId: string,
): Array<{ storyId: string; title: string; category: string; previousScore: number; newScore: number }> {
  const org = getOrganization(db, organizationId);
  if (!org) throw new Error(`Organization not found: ${organizationId}`);

  const stories = listStories(db, organizationId);
  const updates: Array<{ storyId: string; title: string; category: string; previousScore: number; newScore: number }> = [];

  for (const story of stories) {
    const detail = getStoryDetail(db, story.id);
    if (!detail) continue;

    const rescored = calculateBusinessRelevance({
      org,
      storyText: `${detail.story.title}\n${detail.story.canonical_summary}\n${detail.articles.map((a) => `${a.title}\n${a.body_text}`).join("\n")}`,
      category: detail.story.category,
      claims: detail.claims,
      evidenceLabel: detail.story.evidence_label,
    });

    if (rescored.totalScore !== story.relevance_score || rescored.recommendedAction !== story.recommended_action) {
      updateStoryAssessment(db, {
        storyId: story.id,
        relevanceScore: rescored.totalScore,
        relevanceBreakdown: rescored.breakdown,
        relevanceExplanation: rescored.explanation,
        evidenceLabel: story.evidence_label,
        evidenceExplanation: story.evidence_explanation,
        missingEvidence: JSON.parse(story.missing_evidence_json) as string[],
        recommendedAction: rescored.recommendedAction,
        safetyWatch: rescored.safetyWatch ? 1 : 0,
      });
    }

    updates.push({
      storyId: story.id,
      title: story.title,
      category: story.category,
      previousScore: story.relevance_score,
      newScore: rescored.totalScore,
    });
  }

  return updates;
}

function cleanFeedbackTopic(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:me|us|any|all|more|about)\s+/i, "")
    .replace(/\b(?:announcements?|stories|news|articles?|updates?|signals?|reports?|items?|posts?)\b/gi, "")
    .replace(/[?.!"'`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function applyPlainLanguagePreferenceFeedback(
  db: DatabaseSync,
  params: {
    organizationId: string;
    userId?: string;
    instruction: string;
  },
): {
  action: "muted" | "unmuted" | "prioritized" | "unchanged";
  topic: string | null;
  ignoredTopics: string[];
  rescoredStories: Array<{ storyId: string; title: string; category: string; previousScore: number; newScore: number }>;
  protectedSafetyOrRegCount: number;
  summary: string;
} {
  return withTransaction(db, () => {
    const org = getOrganization(db, params.organizationId);
    if (!org) throw new Error(`Organization not found: ${params.organizationId}`);

    const currentIgnored = (() => {
      try {
        return JSON.parse(org.ignored_topics_json) as string[];
      } catch {
        return [] as string[];
      }
    })().map((x) => x.toLowerCase().trim()).filter(Boolean);

    const text = params.instruction.trim();
    const muteMatch = text.match(
      /(?:stop showing(?: me)?|don'?t show(?: me)?|do not show(?: me)?|hide|mute|ignore|less about|no more)\s+(.+)/i,
    );
    const unmuteMatch = text.match(/(?:show|unmute|resume|bring back)\s+(.+?)(?:\s+again)?$/i);
    const boostMatch = text.match(/(?:more like|prioriti[sz]e|focus on)\s+(.+)/i);

    let action: "muted" | "unmuted" | "prioritized" | "unchanged" = "unchanged";
    let topic: string | null = null;
    const nextIgnored = new Set(currentIgnored);
    const ts = nowIso();

    if (muteMatch) {
      topic = cleanFeedbackTopic(muteMatch[1]!);
      if (topic.length >= 2) {
        nextIgnored.add(topic);
        action = "muted";
      }
    } else if (unmuteMatch) {
      topic = cleanFeedbackTopic(unmuteMatch[1]!);
      if (topic.length >= 2) {
        nextIgnored.delete(topic);
        action = "unmuted";
      }
    } else if (boostMatch) {
      topic = cleanFeedbackTopic(boostMatch[1]!);
      if (topic.length >= 2) {
        nextIgnored.delete(topic);
        const priorities = (() => {
          try {
            return JSON.parse(org.strategic_priorities_json) as string[];
          } catch {
            return [] as string[];
          }
        })();
        if (!priorities.some((p) => p.toLowerCase() === topic)) {
          priorities.push(topic);
          db.prepare("UPDATE organizations SET strategic_priorities_json = ?, updated_at = ? WHERE id = ?").run(
            JSON.stringify(priorities),
            ts,
            org.id,
          );
        }
        action = "prioritized";
      }
    }

    const ignoredList = Array.from(nextIgnored);
    db.prepare("UPDATE organizations SET ignored_topics_json = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(ignoredList),
      ts,
      org.id,
    );

    const rescored = rescoreOrganizationStories(db, org.id);
    const protectedCount = rescored.filter(
      (s) => s.category === "safety" || s.category === "regulation",
    ).length;

    appendAuditLog(db, {
      actor: `user:${params.userId ?? "chat"}`,
      event_type: "plain_language_feedback_applied",
      entity_type: "organization",
      entity_id: org.id,
      details: { instruction: text, action, topic, ignoredTopics: ignoredList },
      created_at: ts,
    });

    const summary =
      action === "muted" && topic
        ? `Updated preferences: muted "${topic}" for future/tomorrow's briefings (${rescored.length} stories re-scored). Safety and regulatory alerts remain protected and will still get through.`
        : action === "unmuted" && topic
          ? `Restored "${topic}" to active monitoring (${rescored.length} stories re-scored).`
          : action === "prioritized" && topic
            ? `Prioritized "${topic}" in organization strategy (${rescored.length} stories re-scored).`
            : `No clear preference change parsed from "${text}".`;

    return {
      action,
      topic,
      ignoredTopics: ignoredList,
      rescoredStories: rescored,
      protectedSafetyOrRegCount: protectedCount,
      summary,
    };
  });
}

export interface OpenLoopRecord {
  id: string;
  organization_id: string;
  story_id: string;
  condition_text: string;
  target_supplier: string | null;
  status: "open" | "resolved";
  draft_question: string | null;
  resolved_note: string | null;
  created_at: string;
  updated_at: string;
}

export function syncStoryOpenLoop(
  db: DatabaseSync,
  params: {
    organizationId: string;
    storyId: string;
    storyTitle: string;
    targetSupplier: string | null;
    conditionText: string | null;
    evidenceLabel: string;
  },
): void {
  const ts = nowIso();
  const existing = db
    .prepare("SELECT * FROM open_loops WHERE organization_id = ? AND story_id = ? LIMIT 1")
    .get(params.organizationId, params.storyId) as OpenLoopRecord | undefined;

  if (params.evidenceLabel === "High" || !params.conditionText) {
    if (existing && existing.status === "open") {
      db.prepare(
        `UPDATE open_loops SET status = 'resolved', resolved_note = ?, updated_at = ? WHERE id = ?`,
      ).run(`Condition resolved: evidence grade reached ${params.evidenceLabel}.`, ts, existing.id);
    }
    return;
  }

  const actor = params.targetSupplier?.trim() || "Supplier Account Desk";
  const draftQuestion = `Hi ${actor} team — regarding "${params.storyTitle}", could you confirm in writing: ${params.conditionText}`;

  if (existing) {
    db.prepare(
      `UPDATE open_loops SET condition_text = ?, target_supplier = ?, status = 'open', draft_question = ?, updated_at = ? WHERE id = ?`,
    ).run(params.conditionText, actor, draftQuestion, ts, existing.id);
  } else {
    db.prepare(
      `INSERT INTO open_loops (id, organization_id, story_id, condition_text, target_supplier, status, draft_question, resolved_note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?, NULL, ?, ?)`,
    ).run(createId("loop"), params.organizationId, params.storyId, params.conditionText, actor, draftQuestion, ts, ts);
  }
}

export function resolveStoryOpenLoops(
  db: DatabaseSync,
  params: { organizationId: string; storyId: string; resolvedNote: string },
): void {
  const ts = nowIso();
  db.prepare(
    `UPDATE open_loops SET status = 'resolved', resolved_note = ?, updated_at = ? WHERE organization_id = ? AND story_id = ? AND status = 'open'`,
  ).run(params.resolvedNote, ts, params.organizationId, params.storyId);
}

export function listOpenLoops(
  db: DatabaseSync,
  organizationId: string,
  status: "open" | "resolved" | "all" = "open",
): OpenLoopRecord[] {
  if (status === "all") {
    return db
      .prepare("SELECT * FROM open_loops WHERE organization_id = ? ORDER BY updated_at DESC")
      .all(organizationId) as unknown as OpenLoopRecord[];
  }
  return db
    .prepare("SELECT * FROM open_loops WHERE organization_id = ? AND status = ? ORDER BY updated_at DESC")
    .all(organizationId, status) as unknown as OpenLoopRecord[];
}

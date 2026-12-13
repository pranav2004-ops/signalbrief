import type { DatabaseSync } from "node:sqlite";
import { withTransaction } from "../database/connection.js";
import {
  appendAuditLog,
  createId,
  getOrganization,
  getStoryDetail,
  insertBriefing,
  listBriefings,
  listSources,
  listStories,
  nowIso,
} from "../database/repositories.js";
import { listOpenLoops } from "../corrections/engine.js";
import type { BriefingRecord } from "../domain/types.js";
import { calculateRupeeExposure } from "../ranking/scorer.js";
import { formatWhatWouldChangeThis } from "../verification/verifier.js";

export interface BriefingItem {
  readonly storyId: string;
  readonly title: string;
  readonly development: string;
  readonly whyItMatters: string;
  readonly whatChanged: string;
  readonly whyItMadeBrief: string;
  readonly evidenceLabel: string;
  readonly evidenceExplanation: string;
  readonly relevanceScore: number;
  readonly recommendedAction: string;
  readonly sourceCount: number;
  readonly independentSourceCount: number;
  readonly sourceLinks: Array<{ title: string; url: string; sourceName: string }>;
  readonly safetyWatch: boolean;
  readonly hasCorrection: boolean;
  readonly whatWouldChangeThis: string | null;
  readonly exposureInRupees?: string | null;
}

export interface DroppedBriefItem {
  readonly title: string;
  readonly reason: string;
  readonly bucket: "duplicate" | "hype" | "rumour" | "muted" | "low_relevance";
}

export interface BriefingContent {
  readonly organizationName: string;
  readonly isIllustrativeDemo: boolean;
  readonly generatedAt: string;
  readonly whatChangedSinceYesterday: string;
  readonly actNow: BriefingItem[];
  readonly importantDevelopments: BriefingItem[];
  readonly regulatoryWatch: BriefingItem[];
  readonly emergingSignals: BriefingItem[];
  readonly correctionsSinceLastBrief: Array<{
    readonly storyId: string;
    readonly storyTitle: string;
    readonly oldClaim: string;
    readonly newClaim: string;
    readonly changeSummary: string;
    readonly correctingSourceUrl: string;
    readonly detectedAt: string;
  }>;
  readonly lowConfidenceWatchlist: BriefingItem[];
  readonly monitoringGaps: Array<{
    readonly sourceId: string;
    readonly sourceName: string;
    readonly lastError: string;
    readonly consecutiveFailures: number;
  }>;
  readonly droppedCounts?: {
    readonly totalDropped: number;
    readonly duplicates: number;
    readonly hype: number;
    readonly rumours: number;
    readonly mutedOrLow: number;
  };
  readonly droppedItems?: DroppedBriefItem[];
  readonly openLoops?: Array<{
    readonly storyId: string;
    readonly conditionText: string;
    readonly draftQuestion: string | null;
    readonly status: string;
  }>;
}

export function generateMorningBriefing(
  db: DatabaseSync,
  organizationId: string,
  options: { amendmentNote?: string | null } = {},
): BriefingRecord {
  return withTransaction(db, () => {
    const org = getOrganization(db, organizationId);
    if (!org) throw new Error(`Organization not found: ${organizationId}`);

    const stories = listStories(db, organizationId);
    const sources = listSources(db, organizationId);
    const prevBriefings = listBriefings(db, organizationId);
    const latestPrev = prevBriefings[0] ?? null;

    // Mark previous current briefing as superseded (keeping its original content untouched!)
    if (latestPrev && latestPrev.status === "current") {
      db.prepare("UPDATE briefings SET status = 'superseded' WHERE id = ?").run(latestPrev.id);
    }

    const nextVersion = (latestPrev?.version ?? 0) + 1;
    const ts = nowIso();

    const actNow: BriefingItem[] = [];
    const importantDevelopments: BriefingItem[] = [];
    const regulatoryWatch: BriefingItem[] = [];
    const emergingSignals: BriefingItem[] = [];
    const lowConfidenceWatchlist: BriefingItem[] = [];
    const correctionsSinceLastBrief: BriefingContent["correctionsSinceLastBrief"] = [];
    const droppedItems: DroppedBriefItem[] = [];
    let duplicateCollapsedCount = 0;

    for (const story of stories) {
      if (story.status === "resolved") continue;
      const detail = getStoryDetail(db, story.id);
      if (!detail) continue;

      if (detail.articles.length > 1) {
        duplicateCollapsedCount += detail.articles.length - 1;
        droppedItems.push({
          title: story.title,
          reason: `Collapsed ${detail.articles.length - 1} duplicate/repeated article(s) into ${detail.independenceGroupCount} independent lineage.`,
          bucket: "duplicate",
        });
      }

      const activeClaim =
        detail.claims.find((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted") ??
        detail.claims[0];

      const isProtected = story.safety_watch === 1 || story.category === "regulation" || detail.regulatoryItems.length > 0;
      if (!isProtected && story.relevance_score < 15) {
        droppedItems.push({
          title: story.title,
          reason: `Suppressed by preference/muted topic or outside industry scope (${story.relevance_score}/100).`,
          bucket: "muted",
        });
        continue;
      }

      const missingEv = (() => {
        try {
          return JSON.parse(story.missing_evidence_json) as string[];
        } catch {
          return [] as string[];
        }
      })();

      const exposure = calculateRupeeExposure({ org, claims: detail.claims });

      const item: BriefingItem = {
        storyId: story.id,
        title: story.title,
        development: activeClaim?.claim_text ?? story.canonical_summary,
        whyItMatters: story.relevance_explanation,
        whatChanged:
          detail.corrections.length > 0
            ? detail.corrections[detail.corrections.length - 1]!.change_summary
            : detail.events[detail.events.length - 1]?.description ?? "New signal detected in monitoring window.",
        whyItMadeBrief: `Scored ${story.relevance_score}/100 for ${org.name} (${story.category}; urgency: ${story.urgency}).`,
        evidenceLabel: story.evidence_label,
        evidenceExplanation: story.evidence_explanation,
        relevanceScore: story.relevance_score,
        recommendedAction: story.recommended_action,
        sourceCount: detail.articles.length,
        independentSourceCount: detail.independenceGroupCount,
        sourceLinks: detail.articles.map((a) => ({
          title: a.title,
          url: a.canonical_url,
          sourceName: a.source_name,
        })),
        safetyWatch: story.safety_watch === 1,
        hasCorrection: detail.corrections.length > 0,
        whatWouldChangeThis: formatWhatWouldChangeThis({
          evidenceLabel: story.evidence_label,
          missingEvidence: missingEv,
          subject: activeClaim?.subject,
          isRegulatory: detail.regulatoryItems.length > 0 || story.category === "regulation",
        }),
        exposureInRupees: exposure?.summary ?? null,
      };

      for (const corr of detail.corrections) {
        const oldCl = detail.claims.find((c) => c.id === corr.old_claim_id);
        const newCl = detail.claims.find((c) => c.id === corr.new_claim_id);
        const corrArt = detail.articles.find((a) => a.id === corr.correcting_article_id);
        correctionsSinceLastBrief.push({
          storyId: story.id,
          storyTitle: story.title,
          oldClaim: oldCl?.claim_text ?? "Previous claim",
          newClaim: newCl?.claim_text ?? "Revised claim",
          changeSummary: corr.change_summary,
          correctingSourceUrl: corrArt?.canonical_url ?? "",
          detectedAt: corr.detected_at,
        });
      }

      if (detail.regulatoryItems.length > 0 || story.category === "regulation") {
        regulatoryWatch.push(item);
      } else if (story.safety_watch === 1 || story.relevance_score >= 76) {
        actNow.push(item);
      } else if (story.evidence_label === "Unverified" || (story.evidence_label === "Low" && story.relevance_score < 60)) {
        lowConfidenceWatchlist.push(item);
        const isHype = activeClaim?.claim_status === "company_claim";
        droppedItems.push({
          title: story.title,
          reason: isHype
            ? "Held from top brief: company claim lacking independent validation, cost, or timeline."
            : "Held from top brief: unverified rumour without independent corroboration.",
          bucket: isHype ? "hype" : "rumour",
        });
      } else if (story.relevance_score >= 58) {
        importantDevelopments.push(item);
      } else if (story.relevance_score >= 30) {
        emergingSignals.push(item);
        droppedItems.push({
          title: story.title,
          reason: `Lower business relevance (${story.relevance_score}/100).`,
          bucket: "low_relevance",
        });
      } else {
        droppedItems.push({
          title: story.title,
          reason: `Low relevance background noise (${story.relevance_score}/100).`,
          bucket: "low_relevance",
        });
      }
    }

    const hypeCount = droppedItems.filter((d) => d.bucket === "hype").length;
    const rumourCount = droppedItems.filter((d) => d.bucket === "rumour").length;
    const mutedOrLowCount = droppedItems.filter((d) => d.bucket === "muted" || d.bucket === "low_relevance").length;
    const openLoops = listOpenLoops(db, organizationId, "open").slice(0, 8).map((l) => ({
      storyId: l.story_id,
      conditionText: l.condition_text,
      draftQuestion: l.draft_question,
      status: l.status,
    }));

    const monitoringGaps = sources
      .filter((s) => s.consecutive_failures > 0 || s.status_mode === "unavailable")
      .map((s) => ({
        sourceId: s.id,
        sourceName: s.name,
        lastError: s.last_error ?? "Source unavailable",
        consecutiveFailures: s.consecutive_failures,
      }));

    const whatChangedSinceYesterday =
      correctionsSinceLastBrief.length > 0
        ? `${correctionsSinceLastBrief.length} correction(s) applied (${correctionsSinceLastBrief.map((c) => c.storyTitle).join("; ")}), ${actNow.length} Act Now item(s), ${regulatoryWatch.length} regulatory consultation(s), and ${monitoringGaps.length} visible monitoring gap(s).`
        : `${actNow.length} Act Now item(s), ${importantDevelopments.length} important development(s), ${regulatoryWatch.length} regulatory watch item(s), ${lowConfidenceWatchlist.length} watchlist signal(s), and ${monitoringGaps.length} source monitoring gap(s).`;

    const content: BriefingContent = {
      organizationName: org.name,
      isIllustrativeDemo: org.is_demo_data === 1,
      generatedAt: ts,
      whatChangedSinceYesterday,
      actNow: actNow.slice(0, 5),
      importantDevelopments: importantDevelopments.slice(0, 5),
      regulatoryWatch: regulatoryWatch.slice(0, 5),
      emergingSignals: emergingSignals.slice(0, 5),
      correctionsSinceLastBrief,
      lowConfidenceWatchlist: lowConfidenceWatchlist.slice(0, 5),
      monitoringGaps,
      droppedCounts: {
        totalDropped: duplicateCollapsedCount + hypeCount + rumourCount + mutedOrLowCount,
        duplicates: duplicateCollapsedCount,
        hype: hypeCount,
        rumours: rumourCount,
        mutedOrLow: mutedOrLowCount,
      },
      droppedItems: droppedItems.slice(0, 20),
      openLoops,
    };

    const periodStart = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const record = insertBriefing(db, {
      id: createId("brf"),
      organization_id: organizationId,
      version: nextVersion,
      period_start: periodStart,
      period_end: ts,
      generated_at: ts,
      status: "current",
      content_json: JSON.stringify(content),
      supersedes_briefing_id: latestPrev?.id ?? null,
      amendment_note: options.amendmentNote ?? (correctionsSinceLastBrief.length > 0 ? "Includes post-brief correction updates." : null),
    });

    appendAuditLog(db, {
      actor: "briefing:generator",
      event_type: "briefing_generated",
      entity_type: "briefing",
      entity_id: record.id,
      details: { version: nextVersion, supersedesBriefingId: latestPrev?.id ?? null, gapCount: monitoringGaps.length },
      created_at: ts,
    });

    return record;
  });
}

import type {
  ClaimEvidenceRecord,
  ClaimRecord,
  EvidenceLabel,
} from "../domain/types.js";

export interface NumericalConflict {
  readonly subject: string;
  readonly metric: string;
  readonly values: Array<{
    readonly claimId: string;
    readonly claimStatus: string;
    readonly value: number;
    readonly applicability: string | null;
  }>;
  readonly summary: string;
}

export function detectNumericalConflicts(claims: readonly ClaimRecord[]): NumericalConflict[] {
  const activeOrAll = claims.filter((c) => c.claim_status !== "retracted");
  const groups = new Map<string, ClaimRecord[]>();

  for (const claim of activeOrAll) {
    const key = `${claim.subject.toLowerCase()}::${claim.predicate.toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(claim);
    groups.set(key, list);
  }

  const conflicts: NumericalConflict[] = [];
  for (const [, groupClaims] of groups.entries()) {
    if (groupClaims.length < 2) continue;
    const parsed = groupClaims
      .map((c) => {
        try {
          const val = JSON.parse(c.value_json) as Record<string, unknown>;
          return { claim: c, percentage: typeof val.percentage === "number" ? val.percentage : null };
        } catch {
          return { claim: c, percentage: null };
        }
      })
      .filter((x) => x.percentage !== null);

    const distinctValues = new Set(parsed.map((x) => x.percentage));
    if (distinctValues.size > 1) {
      conflicts.push({
        subject: groupClaims[0]!.subject,
        metric: "percentage",
        values: parsed.map((p) => ({
          claimId: p.claim.id,
          claimStatus: p.claim.claim_status,
          value: p.percentage!,
          applicability: p.claim.applicability_text,
        })),
        summary: `Conflicting figures for ${groupClaims[0]!.subject}: ${parsed
          .map((p) => `${p.percentage}% (${p.claim.claim_status})`)
          .join(" vs ")}`,
      });
    }
  }
  return conflicts;
}

export interface EvidenceAssessment {
  readonly label: EvidenceLabel;
  readonly explanation: string;
  readonly independentSourceCount: number;
  readonly totalSourceCount: number;
  readonly missingEvidence: string[];
  readonly numericalConflicts: NumericalConflict[];
}

export function assessStoryEvidence(params: {
  claims: readonly ClaimRecord[];
  evidence: readonly (ClaimEvidenceRecord & { authority_tier?: string; source_name?: string })[];
  headlineMismatches: readonly string[];
  extractionQualities: readonly string[];
}): EvidenceAssessment {
  const { claims, evidence, headlineMismatches, extractionQualities } = params;

  const uniqueArticles = new Set(evidence.map((e) => e.article_id));
  const uniqueGroups = new Set(evidence.map((e) => e.source_independence_group));
  const independentSourceCount = uniqueGroups.size;
  const totalSourceCount = uniqueArticles.size;

  const currentClaims = claims.filter((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted");
  const hasSuperseded = claims.some((c) => c.claim_status === "superseded");
  const hasRetracted = claims.some((c) => c.claim_status === "retracted");
  const hasPrimaryGov = evidence.some((e) => e.authority_tier === "official_government" || e.evidence_type === "official_draft_document");
  const hasOnlyUnnamed =
    evidence.length > 0 &&
    evidence.every((e) => e.evidence_type.includes("unnamed") || e.evidence_type.includes("anonymous"));
  const hasCompanyClaimOnly =
    currentClaims.length > 0 && currentClaims.every((c) => c.claim_status === "company_claim");
  const hasUnverifiedOnly =
    currentClaims.length > 0 && currentClaims.every((c) => c.claim_status === "unverified");
  const isCorrected = currentClaims.some((c) => c.claim_status === "corrected");

  const activeConflicts = detectNumericalConflicts(currentClaims);
  const allConflicts = detectNumericalConflicts(claims);

  const missingEvidence: string[] = [];
  if (hasOnlyUnnamed) {
    missingEvidence.push("Direct primary confirmation from the named supplier or an official notice.");
  }
  if (totalSourceCount > 1 && independentSourceCount === 1) {
    missingEvidence.push(
      `All ${totalSourceCount} articles trace to 1 underlying source lineage; independent corroboration is absent.`,
    );
  }
  if (hasCompanyClaimOnly) {
    missingEvidence.push("Independent third-party test report, commercial timeline, and $/kWh unit cost data.");
  }
  if (hasUnverifiedOnly) {
    missingEvidence.push("Named OEM/supplier identification and primary operational verification.");
  }
  if (headlineMismatches.length > 0) {
    missingEvidence.push(...headlineMismatches);
  }
  if (extractionQualities.some((q) => q === "ocr_imperfect" || q === "unavailable" || q === "low")) {
    missingEvidence.push("Document extraction quality is imperfect or partial; verify the original source page.");
  }
  if (isCorrected && !hasPrimaryGov) {
    missingEvidence.push("Direct account-specific written confirmation from supplier commercial desk remains pending.");
  }

  let label: EvidenceLabel = "Unverified";
  const reasons: string[] = [];

  if (hasRetracted && currentClaims.length === 0) {
    label = "Disputed";
    reasons.push("Underlying claim was retracted.");
  } else if (activeConflicts.length > 0 || currentClaims.some((c) => c.claim_status === "disputed")) {
    label = "Disputed";
    reasons.push(
      activeConflicts.length > 0
        ? activeConflicts.map((c) => c.summary).join("; ")
        : "Active claims conflict or headline contradicts source document status.",
    );
  } else if (hasPrimaryGov) {
    label = "High";
    reasons.push("Backed directly by an official government/standards document with traceable page-level citation.");
  } else if (isCorrected && hasSuperseded) {
    label = "Moderate";
    const latestClaim = currentClaims[currentClaims.length - 1];
    reasons.push(
      `Clarifying bulletin superseded earlier claim(s) with updated figure (${latestClaim?.claim_text ?? "see timeline"}); prior claim is preserved as superseded while direct account confirmation remains open.`,
    );
  } else if (independentSourceCount >= 2 && !hasOnlyUnnamed) {
    label = "Moderate";
    reasons.push(`Supported by ${independentSourceCount} independent evidence lineages.`);
  } else if (hasUnverifiedOnly) {
    label = "Unverified";
    reasons.push("Single unverified social/anonymous post without named entities or corroboration.");
  } else if (hasOnlyUnnamed || hasCompanyClaimOnly) {
    label = "Low";
    reasons.push(
      hasCompanyClaimOnly
        ? "Single-party company press release with no independent validation, timeline, or cost metrics."
        : `Relies solely on unnamed sourcing (${totalSourceCount} article(s), ${independentSourceCount} independent lineage).`,
    );
  } else if (evidence.some((e) => e.evidence_type === "internal_corroborated_observation" || e.evidence_type === "internal_engineering_thread")) {
    label = "Low";
    reasons.push(
      "Internal engineering thread includes separate field/lab observations, but root cause is unconfirmed and external/supplier verification is pending.",
    );
  } else {
    label = "Moderate";
    reasons.push("Named reporting source with partial provenance; independent second confirmation pending.");
  }

  return {
    label,
    explanation: reasons.join(" "),
    independentSourceCount,
    totalSourceCount,
    missingEvidence: Array.from(new Set(missingEvidence)),
    numericalConflicts: allConflicts,
  };
}

export function formatWhatWouldChangeThis(params: {
  evidenceLabel: EvidenceLabel;
  missingEvidence: readonly string[];
  subject?: string | null;
  isRegulatory?: boolean;
}): string | null {
  const { evidenceLabel, missingEvidence, subject, isRegulatory } = params;
  if (evidenceLabel === "High") {
    return null;
  }
  const actor = subject?.trim() || "the named supplier";
  if (evidenceLabel === "Disputed") {
    return `Resolved if an official primary notice from ${actor} reconciles the conflicting figures or claims.`;
  }
  if (isRegulatory) {
    return `Confirmed as binding law only when a final gazette notification or official signed amendment is published.`;
  }
  const firstGap = missingEvidence[0] ?? "";
  if (/third-party test|unit cost|timeline/i.test(firstGap)) {
    return `Upgrades from company claim if ${actor} publishes independent NABL/ARAI test data, unit cost ($/kWh), and commercial SOP timeline.`;
  }
  if (/named oem|operational verification/i.test(firstGap)) {
    return `Moves from Unverified to Reported/Confirmed if a named OEM or affected supplier confirms publicly or to your procurement desk.`;
  }
  if (/direct primary confirmation|account-specific|unnamed|independent corroboration/i.test(firstGap)) {
    return `Confirmed if ${actor} issues an official circular or 2 independent sources corroborate; check with your account manager.`;
  }
  return firstGap ? `Changes if verified: ${firstGap}` : `Changes if independent primary confirmation is received for ${actor}.`;
}

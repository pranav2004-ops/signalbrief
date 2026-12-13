import {
  DEFAULT_RELEVANCE_WEIGHTS,
  RelevanceWeightsSchema,
  type ClaimRecord,
  type EvidenceLabel,
  type OrganizationRecord,
  type RecommendedAction,
  type RelevanceWeights,
} from "../domain/types.js";

export interface RelevanceScoreResult {
  readonly totalScore: number;
  readonly breakdown: Record<string, number>;
  readonly explanation: string;
  readonly urgency: "critical" | "high" | "normal" | "low";
  readonly noveltyScore: number;
  readonly recommendedAction: RecommendedAction;
  readonly safetyWatch: boolean;
  readonly decisionStructure: {
    readonly facts: string[];
    readonly implications: string[];
    readonly recommendation: RecommendedAction;
    readonly assumptions: string[];
    readonly unknowns: string[];
  };
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function parseRelevanceWeights(raw: string): RelevanceWeights {
  try {
    const parsed = RelevanceWeightsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_RELEVANCE_WEIGHTS;
  } catch {
    return DEFAULT_RELEVANCE_WEIGHTS;
  }
}

export function calculateBusinessRelevance(params: {
  org: OrganizationRecord;
  storyText: string;
  category: string;
  claims: readonly ClaimRecord[];
  evidenceLabel: EvidenceLabel;
  topicBoost?: number;
  isAlreadyKnown?: boolean;
  isDismissed?: boolean;
}): RelevanceScoreResult {
  const { org, storyText, category, claims, evidenceLabel } = params;
  const lower = storyText.toLowerCase();
  const weights = parseRelevanceWeights(org.relevance_weights_json);

  const suppliers = parseJsonArray(org.suppliers_json).map((s) => s.toLowerCase());
  const competitors = parseJsonArray(org.competitors_json).map((s) => s.toLowerCase());
  const ignoredTopics = parseJsonArray(org.ignored_topics_json).map((s) => s.toLowerCase());
  const priorities = parseJsonArray(org.strategic_priorities_json).map((p) => p.toLowerCase());
  const procLower = org.procurement_profile.toLowerCase();
  const geoLower = org.geography.toLowerCase();
  const industryLower = org.industry.toLowerCase();

  const isEvOrg = industryLower.includes("battery") || industryLower.includes("ev");
  const isColdChainOrg = industryLower.includes("cold") || industryLower.includes("pharma");

  const matchesIgnored = ignoredTopics.some((t) => t.length > 3 && lower.includes(t));
  const isEvStory = /(lfp|nmc|sodium-ion|sb-evb-204|sbn-9902|sb-reg-27|ais-156|ais 156|is 17855|lithium|लिथियम|battery pack|2w oem|cell price|bms)/i.test(lower);
  const isColdStory = /(cdsco|fssai|cold chain|reefer|vaccine|cold-chain)/i.test(lower);
  const industryMismatch = (isColdChainOrg && isEvStory && !isColdStory) || (isEvOrg && isColdStory && !isEvStory);

  const activeClaim =
    claims.find((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted") ?? claims[0];

  let claimValue: Record<string, unknown> = {};
  if (activeClaim) {
    try {
      claimValue = JSON.parse(activeClaim.value_json) as Record<string, unknown>;
    } catch {
      claimValue = {};
    }
  }

  const belowMwhOnly = claimValue.applies_below_mwh_only === true;
  const thresholdMwh = typeof claimValue.threshold_mwh === "number" ? claimValue.threshold_mwh : 1;
  const orgHasLargeOrdersOnly =
    procLower.includes("above 5 mwh") || procLower.includes("large-order-only") || procLower.includes(">= 5 mwh");
  const orgHasSmallOrders =
    procLower.includes("0.4") || procLower.includes("0.6") || procLower.includes("below 1 mwh") || procLower.includes("small");

  let rBusiness = 0.25;
  let rFinancial = 0.2;
  let rUrgency = 0.2;
  let rStrategic = 0.25;
  let rSafety = 0.05;
  let rNovelty = 0.65;

  const reasons: string[] = [];
  const facts: string[] = activeClaim ? [activeClaim.claim_text] : [storyText.slice(0, 140)];
  const implications: string[] = [];
  const assumptions: string[] = [];
  const unknowns: string[] = [];

  const supplierHit = suppliers.some((s) => s.length > 2 && lower.includes(s.split(" ")[0]!));
  const competitorHit = competitors.some((c) => c.length > 2 && lower.includes(c.split(" ")[0]!));
  const pctVal = typeof claimValue.percentage === "number" ? Math.abs(claimValue.percentage) : null;
  const subjectName = activeClaim?.subject || "Subject";

  const isProtectedSafetyOrReg =
    category === "safety" ||
    category === "regulation" ||
    Boolean(activeClaim?.claim_type.startsWith("regulatory")) ||
    activeClaim?.claim_type === "safety_signal" ||
    /\b(thermal runaway|recall|sb-evb-204|sbn-9902|ais-156|ais 156|is 17855|gazette|safety defect)\b/i.test(lower);

  if (industryMismatch || (matchesIgnored && !isProtectedSafetyOrReg)) {
    rBusiness = 0.05;
    rFinancial = 0.05;
    rUrgency = 0.05;
    rStrategic = 0.05;
    rSafety = 0.0;
    rNovelty = 0.2;
    reasons.push(`Low relevance for ${org.name} (${org.industry}): outside monitored scope or matches ignored topic.`);
    implications.push("No direct operational impact on current organization profile.");
  } else if (category === "regulation" || activeClaim?.claim_type.startsWith("regulatory")) {
    rBusiness = 0.94;
    rFinancial = 0.72;
    rUrgency = 0.85;
    rStrategic = 0.88;
    rSafety = 0.92;
    rNovelty = 0.85;
    const regRef = storyText.match(/\b(SB-EVB-\d+|SBN-\d+|SB-REG-\d+\/\d+-DRAFT|AIS-\d+(?:\/\d+)?|BIS-TED-\d+\/\d+-DRAFT|IS\s+\d+|[A-Z]{3,}-\d{2,})\b/)?.[1];
    reasons.push(
      `Regulatory update${regRef ? ` (${regRef})` : ""} affecting ${org.industry} certification/compliance (${activeClaim?.applicability_text ?? org.geography}).`,
    );
    implications.push("Compliance and engineering teams should verify applicability and submission deadline against the source document.");
  } else if (category === "safety" || activeClaim?.claim_type === "safety_signal") {
    rBusiness = 0.9;
    rFinancial = 0.75;
    rUrgency = 0.95;
    rStrategic = 0.75;
    rSafety = 0.98;
    rNovelty = 0.9;
    reasons.push(
      `Potential safety/quality anomaly on ${subjectName} requires prompt engineering review regardless of early evidence confidence.`,
    );
    implications.push("Audit affected batch traceability and BMS/QA logs before drawing final conclusions.");
    if (claimValue.root_cause_confirmed === false) {
      unknowns.push("Root cause is not yet confirmed across technical observations.");
    }
  } else if (belowMwhOnly && orgHasLargeOrdersOnly && !orgHasSmallOrders) {
    rBusiness = 0.25;
    rFinancial = 0.15;
    rUrgency = 0.25;
    rStrategic = 0.3;
    rSafety = 0.05;
    rNovelty = 0.75;
    reasons.push(
      `${subjectName}'s ${pctVal ?? ""}% adjustment applies only below ${thresholdMwh} MWh, whereas procurement profile specifies bulk (>= 5 MWh) orders.`,
    );
    implications.push("Mainline bulk contracts appear insulated from the small-order tier adjustment.");
  } else if (
    category === "procurement" ||
    activeClaim?.claim_type === "price_change" ||
    activeClaim?.claim_type === "commodity_price"
  ) {
    const isDrop = typeof claimValue.percentage === "number" && claimValue.percentage < 0;
    const isRecycling = /\brecycl|hydrometallurg|black mass\b/i.test(lower);
    if (isRecycling) {
      rBusiness = 0.42;
      rFinancial = 0.3;
      rUrgency = 0.25;
      rStrategic = 0.55;
      rSafety = 0.1;
      rNovelty = 0.6;
      reasons.push(`Circular supply / recycling development (${subjectName}) offers medium-term optionality without immediate BOM impact.`);
      implications.push("Track for future scrap-pack offtake planning; no immediate procurement action required.");
    } else {
      rBusiness = supplierHit ? 0.92 : 0.76;
      rFinancial = belowMwhOnly ? 0.62 : pctVal && pctVal >= 10 ? 0.88 : 0.78;
      rUrgency = belowMwhOnly ? 0.8 : 0.72;
      rStrategic = 0.72;
      rSafety = 0.08;
      rNovelty = 0.84;
      reasons.push(
        `${supplierHit ? "Configured supplier" : "Supply-chain"} input/pricing signal (${subjectName}${pctVal !== null ? `, ${pctVal}%` : ""}) impacts pack BOM economics${belowMwhOnly ? ` on orders below ${thresholdMwh} MWh` : ""}.`,
      );
      implications.push(
        belowMwhOnly
          ? `Review order batching to keep scheduled deliveries above the ${thresholdMwh} MWh threshold where applicable.`
          : "Verify pricing impact and effective contract terms directly with procurement counterparts.",
      );
      if (evidenceLabel !== "High") {
        unknowns.push(`Written primary confirmation from ${subjectName} commercial desk remains pending.`);
      }
    }
  } else if (activeClaim?.claim_status === "company_claim" || competitorHit) {
    const unvalidated = claimValue.third_party_validated === false;
    rBusiness = competitorHit ? 0.45 : 0.35;
    rFinancial = unvalidated ? 0.2 : 0.45;
    rUrgency = unvalidated ? 0.2 : 0.4;
    rStrategic = 0.55;
    rSafety = 0.1;
    rNovelty = 0.45;
    reasons.push(
      unvalidated
        ? `Company announcement (${subjectName}) lacks commercial timeline, cost figures, or independent validation; low immediate impact.`
        : `Competitor activity (${subjectName}) relevant to ${org.name}'s competitive positioning.`,
    );
    implications.push(
      unvalidated
        ? "No immediate BOM or roadmap shift warranted; monitor for independent test data."
        : "Review product overlap and regional tender impact.",
    );
  } else if (activeClaim?.claim_status === "unverified" || evidenceLabel === "Unverified") {
    rBusiness = 0.6;
    rFinancial = 0.45;
    rUrgency = 0.52;
    rStrategic = 0.66;
    rSafety = 0.1;
    rNovelty = 0.7;
    reasons.push(`Unverified ecosystem signal (${subjectName}) may indicate customer/vendor risk or opportunity if corroborated.`);
    implications.push("Keep on watchlist until named entities or independent confirmation emerge.");
    unknowns.push("Primary entity identity and independent corroboration remain unverified.");
  } else {
    const geoMiss = /\b2028\b|long-dated|land parcel/i.test(lower) && !geoLower.includes("sanand");
    const priorityOverlap = priorities.some((p) => p.split(" ").some((w) => w.length > 4 && lower.includes(w)));
    rBusiness = geoMiss ? 0.3 : priorityOverlap ? 0.65 : 0.48;
    rFinancial = geoMiss ? 0.2 : 0.42;
    rUrgency = geoMiss ? 0.15 : 0.4;
    rStrategic = geoMiss ? 0.4 : 0.52;
    rSafety = 0.1;
    rNovelty = 0.5;
    reasons.push(
      geoMiss
        ? "Long-horizon capacity/land announcement outside near-term operational scope."
        : `General industry signal (${subjectName}) matching ${org.industry} monitoring priorities.`,
    );
    implications.push("Monitor for follow-up developments; no immediate action required.");
  }

  if (suppliers.length === 0) {
    assumptions.push("Company profile has no explicit supplier list; supplier relevance inferred from industry profile.");
  }

  const topicMult = params.topicBoost ?? 1.0;
  const knownPenalty = params.isAlreadyKnown ? 0.65 : 1.0;
  const dismissPenalty = params.isDismissed ? 0.25 : 1.0;
  const mult = topicMult * knownPenalty * dismissPenalty;

  const weightSum =
    weights.business_relevance +
    weights.financial_impact +
    weights.urgency +
    weights.strategic_significance +
    weights.safety_compliance +
    weights.novelty || 100;

  const normalizeWeight = (w: number) => (w / weightSum) * 100;

  const breakdown = {
    business_relevance: Number((rBusiness * normalizeWeight(weights.business_relevance) * mult).toFixed(1)),
    financial_impact: Number((rFinancial * normalizeWeight(weights.financial_impact) * mult).toFixed(1)),
    urgency: Number((rUrgency * normalizeWeight(weights.urgency) * mult).toFixed(1)),
    strategic_significance: Number((rStrategic * normalizeWeight(weights.strategic_significance) * mult).toFixed(1)),
    safety_compliance: Number((rSafety * normalizeWeight(weights.safety_compliance) * mult).toFixed(1)),
    novelty: Number((rNovelty * normalizeWeight(weights.novelty) * mult).toFixed(1)),
  };

  const totalScore = Math.min(
    100,
    Math.max(
      0,
      Number(
        (
          breakdown.business_relevance +
          breakdown.financial_impact +
          breakdown.urgency +
          breakdown.strategic_significance +
          breakdown.safety_compliance +
          breakdown.novelty
        ).toFixed(1),
      ),
    ),
  );

  const safetyWatch = category === "safety" || activeClaim?.claim_type === "safety_signal" || rSafety >= 0.93;
  const urgency: RelevanceScoreResult["urgency"] =
    safetyWatch || totalScore >= 80
      ? "critical"
      : totalScore >= 65
        ? "high"
        : totalScore >= 40
          ? "normal"
          : "low";

  let recommendedAction: RecommendedAction = "monitor next notification";
  if (industryMismatch || (matchesIgnored && !isProtectedSafetyOrReg)) recommendedAction = "no action now";
  else if (category === "regulation" || activeClaim?.claim_type.startsWith("regulatory")) recommendedAction = "consult compliance";
  else if (category === "safety" || activeClaim?.claim_type === "safety_signal") recommendedAction = "escalate for human review";
  else if (activeClaim?.claim_status === "company_claim" && claimValue.third_party_validated === false) recommendedAction = "request test data";
  else if (
    (category === "procurement" || activeClaim?.claim_type === "price_change" || activeClaim?.claim_type === "commodity_price") &&
    !/\b(registrations?|retail sales|macro demand|yoy)\b/i.test(lower)
  ) {
    recommendedAction = /\brecycl/i.test(lower) ? "monitor next notification" : "ask procurement";
  } else if (/\b(registrations?|retail sales|market stat)\b/i.test(lower)) {
    recommendedAction = "no action now";
  } else if (competitorHit) recommendedAction = "investigate competitor";

  const fullExplanation = `${reasons.join(" ")} [Relevance ${totalScore}/100; Evidence: ${evidenceLabel}]`;

  return {
    totalScore,
    breakdown,
    explanation: fullExplanation,
    urgency,
    noveltyScore: Number((rNovelty * 10).toFixed(1)),
    recommendedAction,
    safetyWatch,
    decisionStructure: {
      facts,
      implications,
      recommendation: recommendedAction,
      assumptions,
      unknowns,
    },
  };
}

export interface RupeeExposureResult {
  readonly extraCostLakhs: number;
  readonly affectedMwh: number;
  readonly totalMwh: number;
  readonly rateCrPerMwh: number;
  readonly summary: string;
}

export function calculateRupeeExposure(params: {
  org: OrganizationRecord;
  claims: readonly ClaimRecord[];
  rateCrPerMwh?: number;
}): RupeeExposureResult | null {
  const rateCrPerMwh = params.rateCrPerMwh ?? 1.44; // Illustrative ₹1.44 Cr/MWh baseline LFP cell rate
  const activeClaim =
    params.claims.find((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted") ??
    params.claims[0];
  if (!activeClaim) return null;

  let val: Record<string, unknown> = {};
  try {
    val = JSON.parse(activeClaim.value_json) as Record<string, unknown>;
  } catch {
    val = {};
  }

  const pct = typeof val.percentage === "number" ? val.percentage : null;
  if (pct === null || pct === 0) return null;

  // Derive illustrative quarterly tier order book from org.procurement_profile (default VoltPack: 0.6 MWh spot + 2.2 MWh mainline = 2.8 MWh/qtr)
  const procNums = Array.from(params.org.procurement_profile.matchAll(/(\d+(?:\.\d+)?)\s*MWh/gi))
    .map((m) => Number(m[1]))
    .filter((n) => !Number.isNaN(n) && n > 0 && n <= 50);

  const spotMwh = procNums.find((n) => n < 1) ?? 0.6;
  const mainlineMwh = procNums.find((n) => n >= 1) ?? 2.2;
  const tiers = [spotMwh, mainlineMwh];
  const totalMwh = Number((spotMwh + mainlineMwh).toFixed(2));

  const belowOnly = val.applies_below_mwh_only === true;
  const thresholdMwh = typeof val.threshold_mwh === "number" ? val.threshold_mwh : 1;

  const affectedMwh = Number(
    tiers
      .filter((t) => (!belowOnly ? true : t < thresholdMwh))
      .reduce((acc, n) => acc + n, 0)
      .toFixed(2),
  );

  // Convert Cr -> Lakhs (* 100)
  const extraCostLakhs = Number((affectedMwh * rateCrPerMwh * 100 * (pct / 100)).toFixed(2));
  const absLakhs = Math.abs(extraCostLakhs);
  const signWord = extraCostLakhs >= 0 ? `+₹${absLakhs} lakh/qtr` : `-₹${absLakhs} lakh/qtr savings`;

  const supersedesVal =
    typeof val.replaces_percentage === "number" && val.replaces_percentage !== pct
      ? Number((totalMwh * rateCrPerMwh * 100 * (val.replaces_percentage / 100)).toFixed(2))
      : null;

  const beforeNote =
    supersedesVal !== null ? ` (down from +₹${Math.abs(supersedesVal)} lakh before correction)` : "";

  const summary =
    `Est. exposure: ${signWord} on ${affectedMwh}/${totalMwh} MWh/qtr${belowOnly ? ` (<${thresholdMwh} MWh spot tier only; ${mainlineMwh} MWh bulk exempt)` : " (all tiers)"}${beforeNote} [illustrative order book @ ₹${rateCrPerMwh} Cr/MWh].`;

  return {
    extraCostLakhs,
    affectedMwh,
    totalMwh,
    rateCrPerMwh,
    summary,
  };
}

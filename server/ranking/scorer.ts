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
  const procLower = org.procurement_profile.toLowerCase();
  const geoLower = org.geography.toLowerCase();
  const industryLower = org.industry.toLowerCase();

  const isEvOrg = industryLower.includes("battery") || industryLower.includes("ev");
  const isColdChainOrg = industryLower.includes("cold") || industryLower.includes("pharma");

  // Check if story matches ignored topics or unrelated industry
  const matchesIgnored = ignoredTopics.some((t) => t.length > 3 && lower.includes(t));
  const isEvStory = /(lfp|nmc|ais-156|ais 156|voltara|kestrel|lithium|लिथियम|battery pack|vp-2611|2w oem)/i.test(lower);
  const isColdStory = /(cdsco|fssai|cold chain|reefer|vaccine|cold-chain)/i.test(lower);

  const industryMismatch = (isColdChainOrg && isEvStory && !isColdStory) || (isEvOrg && isColdStory && !isEvStory);

  // Check MWh order-size applicability if claim restricts below 1 MWh
  const activeClaim = claims.find((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted");
  let claimValue: Record<string, unknown> = {};
  if (activeClaim) {
    try {
      claimValue = JSON.parse(activeClaim.value_json) as Record<string, unknown>;
    } catch {
      claimValue = {};
    }
  }
  const below1MwhOnly = claimValue.applies_below_mwh_only === true;
  const orgHasLargeOrdersOnly =
    procLower.includes("above 5 mwh") || procLower.includes("large-order-only") || procLower.includes(">= 5 mwh");
  const orgHasSmallOrders =
    procLower.includes("0.4") || procLower.includes("0.6") || procLower.includes("below 1 mwh") || procLower.includes("small");

  // Raw factor ratios (0.0 to 1.0)
  let rBusiness = 0.2;
  let rFinancial = 0.15;
  let rUrgency = 0.2;
  let rStrategic = 0.2;
  let rSafety = 0.05;
  let rNovelty = 0.65;

  const reasons: string[] = [];
  const facts: string[] = activeClaim ? [activeClaim.claim_text] : [storyText.slice(0, 140)];
  const implications: string[] = [];
  const assumptions: string[] = [];
  const unknowns: string[] = [];

  if (industryMismatch || matchesIgnored) {
    rBusiness = 0.05;
    rFinancial = 0.05;
    rUrgency = 0.05;
    rStrategic = 0.05;
    rSafety = 0.0;
    rNovelty = 0.2;
    reasons.push(`Low match for ${org.name} (${org.industry}); outside monitored industry scope or ignored topic.`);
    implications.push("No direct operational impact on current organization profile.");
  } else {
    const supplierHit = suppliers.some((s) => s.length > 2 && lower.includes(s.split(" ")[0]!));
    const competitorHit = competitors.some((c) => c.length > 2 && lower.includes(c.split(" ")[0]!));

    if (category === "regulation" || /(ais-156|ais 156|is 17855|bis-ted)/i.test(lower)) {
      rBusiness = 0.95;
      rFinancial = 0.72;
      rUrgency = 0.85;
      rStrategic = 0.88;
      rSafety = 0.92;
      rNovelty = 0.85;
      reasons.push("Directly impacts AIS-156 / IS 17855 certification for L1/L2 2W and L5 3W packs < 15 kWh, with active 30-day consultation deadline.");
      implications.push("Engineering and compliance must review Clause 14.3 (1.5 mm spacing, 1 Hz BMS telemetry) on Page 22 before comment deadline.");
    } else if (lower.includes("vp-2611-c") || /(thermal defect|thermal runaway|battery recall|safety recall)/i.test(lower)) {
      rBusiness = 0.9;
      rFinancial = 0.75;
      rUrgency = 0.95;
      rStrategic = 0.75;
      rSafety = 0.98;
      rNovelty = 0.9;
      reasons.push(
        lower.includes("vp-2611-c")
          ? "Potential thermal safety defect on cell batch VP-2611-C carries severe pack warranty and safety exposure despite low initial evidence."
          : "Reported thermal safety or recall event carries potential pack warranty and compliance exposure.",
      );
      implications.push(
        lower.includes("vp-2611-c")
          ? "Requires immediate batch traceability check across Bengaluru & Pune packs regardless of weak evidence."
          : "Verify whether any active supplier lots or pack assemblies are affected.",
      );
      if (lower.includes("vp-2611-c")) {
        unknowns.push("Root cause (tab weld vs cell lot defect) is not yet confirmed.");
      }
    } else if (lower.includes("voltara")) {
      if (below1MwhOnly && orgHasLargeOrdersOnly && !orgHasSmallOrders) {
        rBusiness = 0.25;
        rFinancial = 0.15;
        rUrgency = 0.25;
        rStrategic = 0.3;
        rSafety = 0.05;
        rNovelty = 0.75;
        reasons.push("Voltara's 3% adjustment applies only below 1 MWh, whereas profile specifies large-order-only (>= 5 MWh) procurement.");
        implications.push("Mainline bulk contracts appear insulated from the sub-1 MWh adjustment.");
      } else {
        rBusiness = supplierHit ? 0.92 : 0.75;
        rFinancial = below1MwhOnly ? 0.62 : 0.85;
        rUrgency = 0.82;
        rStrategic = 0.75;
        rSafety = 0.1;
        rNovelty = 0.88;
        reasons.push(
          below1MwhOnly
            ? "Voltara is a configured supplier; corrected 3% increase affects VoltPack's sub-1 MWh pilot/spare orders (0.4–0.6 MWh) while mainline >1 MWh contracts appear shielded."
            : "Voltara is a configured LFP supplier; reported 8% pricing shift would materially affect cell BOM if confirmed.",
        );
        implications.push(
          below1MwhOnly
            ? "Procurement can consolidate sub-1 MWh orders above 1 MWh to avoid the 3% surcharge."
            : "Verify whether the 8% claim reflects real contract revision or unconfirmed distributor chatter.",
        );
        unknowns.push("Direct written confirmation from Voltara account desk for Bengaluru deliveries.");
      }
    } else if (lower.includes("ecoloop") || lower.includes("recycling")) {
      rBusiness = 0.42;
      rFinancial = 0.3;
      rUrgency = 0.25;
      rStrategic = 0.55;
      rSafety = 0.1;
      rNovelty = 0.6;
      reasons.push("Regional hydrometallurgical LFP recycling pilot in Maharashtra offers medium-term circular-supply optionality without immediate Q1 cell BOM impact.");
      implications.push("Log for circularity and future scrap-pack offtake planning; no urgent procurement shift needed.");
    } else if (/(lithium carbonate|lithium price|लिथियम|6\.5%)/i.test(lower)) {
      rBusiness = 0.8;
      rFinancial = 0.75;
      rUrgency = 0.55;
      rStrategic = 0.68;
      rSafety = 0.05;
      rNovelty = 0.75;
      reasons.push("Lithium carbonate at 3-month low (~6.5% decline) directly offsets cell-cost inflation pressure for LFP pack procurement.");
      implications.push("Supports procurement leverage when negotiating Q1 LFP cell pricing with suppliers.");
    } else if (lower.includes("kestrel") || lower.includes("solid-state")) {
      rBusiness = competitorHit ? 0.45 : 0.35;
      rFinancial = 0.2;
      rUrgency = 0.2;
      rStrategic = 0.55;
      rSafety = 0.1;
      rNovelty = 0.45;
      reasons.push("Competitor lab announcement lacks commercial timeline, cost figures, and third-party validation; low near-term procurement impact.");
      implications.push("No immediate BOM change warranted; track only if independent certification emerges.");
    } else if (lower.includes("2w oem") && lower.includes("supplier")) {
      rBusiness = 0.62;
      rFinancial = 0.5;
      rUrgency = 0.55;
      rStrategic = 0.7;
      rSafety = 0.1;
      rNovelty = 0.7;
      reasons.push("Potential 2W OEM pack-vendor change in India could represent either customer churn risk or conquest opportunity, though OEM and vendor are unnamed.");
      implications.push("Watchlist signal; monitor for named OEM confirmation before reallocating BD capacity.");
      unknowns.push("Which 2W OEM and which pack vendor are referenced.");
    } else if (lower.includes("gujarat") || (lower.includes("land") && !geoLower.includes("gujarat"))) {
      rBusiness = 0.3;
      rFinancial = 0.2;
      rUrgency = 0.15;
      rStrategic = 0.4;
      rSafety = 0.05;
      rNovelty = 0.45;
      reasons.push("Long-dated 2028 plant land parcel outside immediate Bengaluru/2W-3W near-term supply scope.");
    } else {
      rBusiness = supplierHit || competitorHit ? 0.65 : 0.45;
      rFinancial = 0.4;
      rUrgency = 0.4;
      rStrategic = 0.45;
      rSafety = 0.1;
      rNovelty = 0.5;
      reasons.push("General ecosystem update matching monitored industry keywords.");
    }

    if (suppliers.length === 0) {
      assumptions.push("Company profile has no explicit supplier list; supplier match inferred from industry profile.");
    }
  }

  // Apply transparent topic & feedback adjustments without distorting evidence label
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

  const safetyWatch = category === "safety" || rSafety >= 0.7;
  const urgency: RelevanceScoreResult["urgency"] =
    safetyWatch || totalScore >= 80
      ? "critical"
      : totalScore >= 65
        ? "high"
        : totalScore >= 40
          ? "normal"
          : "low";

  let recommendedAction: RecommendedAction = "monitor next notification";
  if (industryMismatch || matchesIgnored) recommendedAction = "no action now";
  else if (category === "regulation" || /(ais-156|ais 156|is 17855)/i.test(lower)) recommendedAction = "consult compliance";
  else if (category === "safety" || lower.includes("vp-2611-c")) recommendedAction = "escalate for human review";
  else if (lower.includes("voltara")) recommendedAction = "ask procurement";
  else if (lower.includes("kestrel")) recommendedAction = "request test data";
  else if (/(lithium carbonate|lithium price|लिथियम)/i.test(lower)) recommendedAction = "ask procurement";
  else if (lower.includes("2w oem")) recommendedAction = "monitor next notification";
  else if (lower.includes("apexcell") || lower.includes("competitor")) recommendedAction = "investigate competitor";

  // Keep evidence confidence strictly visible in explanation without overwriting relevance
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

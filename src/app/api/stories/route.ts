import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { getOrganization, getStoryDetail, listArticlesByOrg, listStories } from "@server/database/repositories";

export const runtime = "nodejs";

function stripBoilerplate(text: string): string {
  return text
    .replace(/\s*\(Illustrative Fictional Company\)/gi, "")
    .replace(/^[^"]+reports\s+"[^"]+"\.\s*/i, "")
    .replace(/Matched\s+[\s\S]*?signals\s*\([^)]*\)\s*within\s*[\s\S]*?\)\)\.?/gi, "")
    .replace(/This development is currently reported by[^.]*\./gi, "")
    .replace(/This story consolidates[^.]*\./gi, "")
    .replace(/Within [^,]+, this falls under[^.]*\./gi, "")
    .replace(/Current evidence confidence is assessed[^.]*\./gi, "")
    .replace(/Depending on how this evolves,[^.]*\./gi, "")
    .replace(/The recommended operational posture[^.]*\./gi, "")
    .replace(/\s*Review impact on procurement, compliance, and competitive positioning\.?$/i, "")
    .trim();
}

function splitCleanSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
}

function buildTwoLineSummary(params: {
  title: string;
  canonicalSummary: string;
  relevanceExplanation: string;
  articles: ReadonlyArray<{ body_text: string }>;
  orgName: string;
  orgIndustry: string;
}): { whatHappened: string; businessImpact: string } {
  const titleLower = params.title.trim().toLowerCase();
  const cleanCanon = stripBoilerplate(params.canonicalSummary ?? "");
  const cleanRel = stripBoilerplate(params.relevanceExplanation ?? "");

  let whatHappened = "";
  for (const s of splitCleanSentences(cleanCanon)) {
    if (s.toLowerCase().replace(/[.!?]+$/, "") !== titleLower) {
      whatHappened = s;
      break;
    }
  }
  if (!whatHappened) {
    for (const art of params.articles) {
      for (const s of splitCleanSentences(stripBoilerplate(art.body_text ?? ""))) {
        if (s.toLowerCase().replace(/[.!?]+$/, "") !== titleLower) {
          whatHappened = s;
          break;
        }
      }
      if (whatHappened) break;
    }
  }
  if (!whatHappened) {
    whatHappened = `Industry reporting covers ${params.title}.`;
  }

  const relSentences = splitCleanSentences(cleanRel);
  const businessImpact =
    relSentences[0] ||
    `Direct relevance to ${params.orgName} across ${params.orgIndustry} procurement, compliance, and supply-chain planning.`;

  return { whatHappened, businessImpact };
}

type CompetitorMaturity = "Commercial / CapEx" | "Early Stage / R&D" | "Policy / Macro";

function classifyMaturity(title: string, body: string, category: string): CompetitorMaturity {
  const text = `${title} ${body}`.toLowerCase();
  if (
    category === "regulation" ||
    /(trade deal|tariff|import duty|scheme|pli|ministry|policy|regulation|subsidy|export ban|customs|pact|incentive)/i.test(
      text,
    )
  ) {
    return "Policy / Macro";
  }
  if (
    /(seed|funding|invests|raises|series [abc]|venture|startup|r&d|research|prototype|lab|pilot|solid-state|silicon anode|sodium-ion|breakthrough)/i.test(
      text,
    )
  ) {
    return "Early Stage / R&D";
  }
  return "Commercial / CapEx";
}

function extractEntityTag(title: string): string {
  const cleanTitle = title.replace(/\s+-\s+[^-]+$/, "").trim();
  const known = [
    "DHL",
    "GroKalp H2CNT",
    "YourNest",
    "PCBL",
    "Ola Electric",
    "Ather",
    "Tata",
    "Reliance",
    "Exide",
    "Amara Raja",
    "BYD",
    "Tesla",
    "CATL",
    "Kestrel",
    "Voltara",
    "Ministry of Heavy Industries",
    "India-Canada",
    "India-US",
  ];
  for (const k of known) {
    if (cleanTitle.toLowerCase().includes(k.toLowerCase())) return k;
  }
  // Fallback: first 1-2 capitalized words that aren't generic
  const match = cleanTitle.match(/\b([A-Z][A-Za-z0-9&.-]{1,18}(?:\s+[A-Z][A-Za-z0-9&.-]{1,18})?)\b/);
  return match?.[1] ?? "Ecosystem";
}

function buildStrategicTakeaway(params: {
  whatHappened: string;
  businessImpact: string;
  maturity: CompetitorMaturity;
  orgIndustry: string;
}): string {
  const isGenericImpact =
    params.businessImpact.startsWith("Direct relevance to") ||
    params.businessImpact.startsWith("General ecosystem update");
  if (!isGenericImpact && params.businessImpact.length >= 20) {
    return params.businessImpact;
  }
  if (params.whatHappened.length >= 20 && !params.whatHappened.startsWith("Industry reporting covers")) {
    return params.whatHappened;
  }
  if (params.maturity === "Policy / Macro") {
    return `Shifts trade, tariff, or localization rules affecting ${params.orgIndustry} costs and sourcing.`;
  }
  if (params.maturity === "Early Stage / R&D") {
    return `Early-stage R&D or funding signal; monitor for commercial scale-up and qualification timelines.`;
  }
  return `Signals active capacity or supply-chain expansion relevant to ${params.orgIndustry}.`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const category = url.searchParams.get("category")?.trim();
  const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const db = getInitializedDb();
  const org = getOrganization(db, orgId);
  const orgName = (org?.name ?? "VoltPack Systems").replace(/\s*\(Illustrative Fictional Company\)/gi, "");
  const orgIndustry = org?.industry ?? "EV Battery Pack Manufacturing";

  const stories = listStories(db, orgId)
    .filter((s) => s.organization_id === orgId)
    .filter((s) => (!category || category === "all" ? true : s.category === category))
    .map((s) => {
      const detail = getStoryDetail(db, s.id);
      const articles = detail?.articles ?? [];
      const claims = detail?.claims ?? [];
      const { whatHappened, businessImpact } = buildTwoLineSummary({
        title: s.title,
        canonicalSummary: s.canonical_summary,
        relevanceExplanation: s.relevance_explanation,
        articles,
        orgName,
        orgIndustry,
      });
      const combinedBody = articles.map((a) => a.body_text).join(" ");
      const maturity = classifyMaturity(s.title, combinedBody, s.category);
      const entityTag = extractEntityTag(s.title);
      const strategicTakeaway = buildStrategicTakeaway({
        whatHappened,
        businessImpact,
        maturity,
        orgIndustry,
      });

      return {
        ...s,
        whatHappened,
        businessImpact,
        maturity,
        entityTag,
        strategicTakeaway,
        primarySource: articles[0]?.source_name ?? "Industry Wire",
        publishedAt: articles[0]?.published_at ?? s.last_updated_at,
        relevanceBreakdown: JSON.parse(s.relevance_breakdown_json || "{}"),
        missingEvidence: JSON.parse(s.missing_evidence_json || "[]"),
        articleCount: articles.length,
        independentSourceCount: detail?.independenceGroupCount ?? 0,
        independenceGroups: detail?.independenceGroups ?? [],
        correctionCount: detail?.corrections.length ?? 0,
        activeClaims: claims.filter((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted"),
        supersededClaims: claims.filter((c) => c.claim_status === "superseded" || c.claim_status === "retracted"),
        articles: articles.map((a) => ({
          id: a.id,
          title: a.title,
          source_name: a.source_name,
          canonical_url: a.canonical_url,
          published_at: a.published_at,
          relationship_type: a.relationship_type,
        })),
      };
    })
    .filter((s) => {
      if (!q) return true;
      return `${s.title} ${s.whatHappened} ${s.businessImpact} ${s.activeClaims.map((c) => c.claim_text).join(" ")}`
        .toLowerCase()
        .includes(q);
    });

  const articles = listArticlesByOrg(db, orgId);
  return NextResponse.json({ stories, articles });
}

import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { getOrganization } from "@server/database/repositories";
import { generateMorningBriefing } from "@server/briefing/generator";

export const runtime = "nodejs";

export interface TickerMetric {
  label: string;
  value: string;
  changePct: string | null;
  up: boolean | null;
}

const TICKER_SYMBOLS: ReadonlyArray<{ label: string; symbol: string; prefix?: string }> = [
  { label: "NIFTY 50", symbol: "^NSEI" },
  { label: "S&P 500", symbol: "^GSPC" },
  { label: "Brent Crude", symbol: "BZ=F", prefix: "$" },
  { label: "USD/INR", symbol: "INR=X", prefix: "₹" },
];

let cachedTicker: { fetchedAt: number; items: TickerMetric[] } | null = null;

async function fetchMarketTicker(): Promise<TickerMetric[]> {
  if (cachedTicker && Date.now() - cachedTicker.fetchedAt < 5 * 60 * 1000) {
    return cachedTicker.items;
  }

  const items = await Promise.all(
    TICKER_SYMBOLS.map(async ({ label, symbol, prefix }) => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2500);
        const res = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=2d`,
          { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0" } },
        );
        clearTimeout(t);
        const json = (await res.json()) as {
          chart?: { result?: Array<{ meta?: { regularMarketPrice?: number; chartPreviousClose?: number } }> };
        };
        const meta = json?.chart?.result?.[0]?.meta;
        const price = meta?.regularMarketPrice;
        const prev = meta?.chartPreviousClose;
        if (typeof price === "number") {
          const diffPct = typeof prev === "number" && prev !== 0 ? ((price - prev) / prev) * 100 : null;
          const formatted = price.toLocaleString("en-IN", { maximumFractionDigits: 2 });
          return {
            label,
            value: `${prefix ?? ""}${formatted}`,
            changePct: diffPct !== null ? `${diffPct >= 0 ? "+" : ""}${diffPct.toFixed(2)}%` : null,
            up: diffPct !== null ? diffPct >= 0 : null,
          };
        }
      } catch {
        // Fallback below
      }
      return { label, value: "—", changePct: null, up: null };
    }),
  );

  cachedTicker = { fetchedAt: Date.now(), items };
  return items;
}

function getIstDateString(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function splitCleanSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
}

function stripBoilerplate(text: string): string {
  return text
    .replace(/\s*\(Illustrative Fictional Company\)/gi, "")
    .replace(/^[^"]+reports\s+"[^"]+"\.\s*/i, "")
    .replace(/Matched\s+[\s\S]*?signals\s*\([^)]*\)\s*within\s*[\s\S]*?\)\)\.?/gi, "")
    .replace(/\s*Review impact on procurement, compliance, and competitive positioning\.?$/i, "")
    .trim();
}

function extractSentencesAndBullets(params: {
  title: string;
  canonicalSummary: string;
  bodyText: string;
  relevanceExplanation: string;
  orgIndustry: string;
}): {
  whatHappened: string;
  whyItMatters: string;
  bullets: string[];
  fullContext: string;
} {
  const titleLower = params.title.trim().toLowerCase();
  const cleanCanon = stripBoilerplate(params.canonicalSummary ?? "");
  const cleanBody = stripBoilerplate(params.bodyText ?? "");
  const cleanRel = stripBoilerplate(params.relevanceExplanation ?? "");

  const pool: string[] = [];
  const addUnique = (s: string) => {
    const trimmed = s.trim();
    if (trimmed.length < 20) return;
    if (trimmed.toLowerCase().replace(/[.!?]+$/, "") === titleLower) return;
    const normalized = trimmed.toLowerCase();
    if (!pool.some((p) => p.toLowerCase() === normalized || p.toLowerCase().includes(normalized))) {
      pool.push(/[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`);
    }
  };

  for (const s of splitCleanSentences(cleanCanon)) addUnique(s);
  for (const s of splitCleanSentences(cleanBody)) {
    addUnique(s);
    if (pool.length >= 6) break;
  }

  const whatHappened =
    pool[0] || `Recent reporting covers "${params.title}" across monitored industry sources.`;

  const relSentences = splitCleanSentences(cleanRel);
  const whyItMatters =
    relSentences[0] ||
    pool[1] ||
    `This development is relevant to ${params.orgIndustry} supply-chain costs, procurement planning, or market positioning.`;

  const bullets: string[] = [];
  if (pool[0]) bullets.push(pool[0]);
  if (pool[1]) bullets.push(pool[1]);
  else bullets.push(whyItMatters);
  if (pool[2]) bullets.push(pool[2]);
  else if (relSentences[0] && bullets[1] !== relSentences[0]) bullets.push(relSentences[0]);

  const fullParts = [...pool];
  for (const rs of relSentences) {
    if (!fullParts.some((p) => p.toLowerCase() === rs.toLowerCase())) {
      fullParts.push(rs);
    }
  }
  if (fullParts.length < 2) {
    fullParts.push(whyItMatters);
  }

  return {
    whatHappened,
    whyItMatters,
    bullets: bullets.slice(0, 3),
    fullContext: fullParts.slice(0, 6).join(" "),
  };
}

type BriefCategory =
  | "Markets & Macro"
  | "Tech & Supply Chain"
  | "Policy & Regulation"
  | "Competitor & Industry Moves";

function classifyStoryCategory(title: string, body: string, dbCategory: string): BriefCategory {
  const text = `${title} ${body}`.toLowerCase();
  if (
    dbCategory === "regulation" ||
    /(policy|regulation|tariff|import duty|trade deal|pact|government|ministry|bis|ais-156|tax|subsidy|export|customs|parliament)/i.test(
      text,
    )
  ) {
    return "Policy & Regulation";
  }
  if (
    /(battery|lithium|lfp|sodium-ion|ev |electric vehicle|solid-state|bms|tech|ai |chip|semiconductor|charging|cell|supply chain|logistics)/i.test(
      text,
    )
  ) {
    return "Tech & Supply Chain";
  }
  if (
    /(launch|launches|oem|competitor|plant|factory|partnership|acquisition|merger|investment|expansion|dhl|tata|ola|ather|byd|tesla|kestrel)/i.test(
      text,
    )
  ) {
    return "Competitor & Industry Moves";
  }
  return "Markets & Macro";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();
  const org = getOrganization(db, orgId);

  const now = new Date();
  const todayIst = getIstDateString(now);
  const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  let targetDate = getIstDateString(yesterdayDate);

  const queryStoriesForDate = (dateStr: string) =>
    db
      .prepare(
        `SELECT st.id AS storyId,
                st.title,
                st.category,
                st.canonical_summary,
                st.relevance_score,
                st.relevance_explanation,
                st.last_updated_at,
                a.body_text,
                a.original_url,
                COALESCE(a.published_at, a.first_seen_at) AS article_date,
                GROUP_CONCAT(DISTINCT s.name) AS sourceNames
         FROM stories st
         JOIN story_articles sa ON sa.story_id = st.id
         JOIN articles a ON a.id = sa.article_id
         JOIN sources s ON s.id = a.source_id
         WHERE st.organization_id = ?
           AND st.is_demo_data = 0
           AND substr(COALESCE(a.published_at, a.first_seen_at), 1, 10) = ?
         GROUP BY st.id
         ORDER BY st.relevance_score DESC, COALESCE(a.published_at, a.first_seen_at) DESC
         LIMIT 25`,
      )
      .all(orgId, dateStr) as Array<{
      storyId: string;
      title: string;
      category: string;
      canonical_summary: string;
      relevance_score: number;
      relevance_explanation: string;
      last_updated_at: string;
      body_text: string;
      original_url: string;
      article_date: string;
      sourceNames: string;
    }>;

  let rows = queryStoriesForDate(targetDate);

  // If yesterday has fewer than 3 stories, top up from the most recent relevant stories so Top 3 is always populated
  if (rows.length < 3) {
    const existingIds = new Set(rows.map((r) => r.storyId));
    const recentFallback = db
      .prepare(
        `SELECT st.id AS storyId,
                st.title,
                st.category,
                st.canonical_summary,
                st.relevance_score,
                st.relevance_explanation,
                st.last_updated_at,
                a.body_text,
                a.original_url,
                COALESCE(a.published_at, a.first_seen_at) AS article_date,
                GROUP_CONCAT(DISTINCT s.name) AS sourceNames
         FROM stories st
         JOIN story_articles sa ON sa.story_id = st.id
         JOIN articles a ON a.id = sa.article_id
         JOIN sources s ON s.id = a.source_id
         WHERE st.organization_id = ?
           AND st.is_demo_data = 0
         GROUP BY st.id
         ORDER BY st.relevance_score DESC, COALESCE(a.published_at, a.first_seen_at) DESC
         LIMIT 25`,
      )
      .all(orgId) as typeof rows;

    for (const r of recentFallback) {
      if (!existingIds.has(r.storyId)) {
        rows.push(r);
        existingIds.add(r.storyId);
      }
      if (rows.length >= 12) break;
    }

    if (rows.length > 0 && rows[0]?.article_date) {
      targetDate = rows[0].article_date.slice(0, 10) || targetDate;
    }
  }

  const orgIndustry = org?.industry ?? "your industry";
  const enriched = rows.map((row) => {
    const parsed = extractSentencesAndBullets({
      title: row.title,
      canonicalSummary: row.canonical_summary,
      bodyText: row.body_text,
      relevanceExplanation: row.relevance_explanation,
      orgIndustry,
    });
    const sources = (row.sourceNames ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const briefCategory = classifyStoryCategory(row.title, row.body_text, row.category);
    return {
      storyId: row.storyId,
      title: row.title,
      sources: Array.from(new Set(sources)),
      publishedAt: row.article_date,
      url: row.original_url,
      category: briefCategory,
      ...parsed,
    };
  });

  const top3 = enriched.slice(0, 3);
  const rest = enriched.slice(3);

  const categoryOrder: BriefCategory[] = [
    "Markets & Macro",
    "Tech & Supply Chain",
    "Policy & Regulation",
    "Competitor & Industry Moves",
  ];

  const categories = categoryOrder
    .map((name) => ({
      name,
      items: rest.filter((item) => item.category === name),
    }))
    .filter((c) => c.items.length > 0);

  const totalWords = enriched
    .map((e) => `${e.title} ${e.whatHappened} ${e.whyItMatters} ${e.bullets.join(" ")}`)
    .join(" ")
    .split(/\s+/).length;
  const readTimeMinutes = Math.max(1, Math.min(5, Math.ceil(totalWords / 220)));

  const ticker = await fetchMarketTicker();

  return NextResponse.json({
    organizationName: org?.name ?? "Your Company",
    date: targetDate,
    readTimeMinutes,
    ticker,
    top3,
    categories,
  });
}

export async function POST(request: Request) {
  let orgId = resolveOrgId(null);
  let amendmentNote: string | undefined;
  try {
    const body = (await request.json()) as { orgId?: string; amendmentNote?: string };
    if (body.orgId) orgId = body.orgId;
    amendmentNote = body.amendmentNote;
  } catch {
    // ignore empty body
  }
  const db = getInitializedDb();
  const created = generateMorningBriefing(db, orgId, { amendmentNote });
  return NextResponse.json({
    ok: true,
    briefing: { ...created, content: JSON.parse(created.content_json) },
  });
}

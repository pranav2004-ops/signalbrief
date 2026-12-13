import type { DatabaseSync } from "node:sqlite";
import type { ArticleRecord, StoryRecord, StoryRelationshipType } from "../domain/types.js";

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "for", "of", "to", "in", "on", "at", "by", "with", "from",
  "is", "are", "was", "were", "be", "been", "that", "this", "as", "it", "its", "will", "may",
  "could", "says", "said", "report", "reports", "article", "news", "update", "demo", "data",
  "illustrative", "next", "quarter", "new", "their", "about", "into", "over", "under", "more",
]);

const KNOWN_ENTITIES = [
  "voltara", "kestrel", "apexcell", "gridvolt", "ecoloop", "voltpack",
  "bis-ted-27", "ais-156", "ais 156", "ais-038", "is 17855", "morth", "niti",
  "vp-2611-c", "cdsco", "fssai",
];

export function tokenizeNormalized(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

const TITLE_ENTITY_IGNORE = new Set([
  "the", "a", "an", "and", "or", "for", "of", "to", "in", "on", "at", "by", "with", "from",
  "new", "top", "live", "news", "world", "india", "indian", "us", "uk", "how", "why", "what",
  "launches", "launch", "says", "said", "amid", "after", "over", "under", "big", "deal",
  "talks", "report", "reports", "update", "business", "market", "supply", "chain", "company",
  "watch", "centre", "center", "excellence", "network", "across", "global", "national",
]);

function extractDynamicBrands(text: string): string[] {
  const brands: string[] = [];
  const matches = text.match(/\b[A-Z][A-Za-z0-9&.-]{1,24}\b/g) ?? [];
  for (const m of matches) {
    const clean = m.replace(/[.,:;!?]+$/, "").toLowerCase();
    if (clean.length >= 3 && !TITLE_ENTITY_IGNORE.has(clean) && !STOP_WORDS.has(clean)) {
      brands.push(clean);
    }
  }
  return brands;
}

export function extractEntitiesAndTopics(text: string): {
  entities: string[];
  topics: string[];
  numbers: string[];
} {
  const lower = text.toLowerCase();
  const entities: string[] = [];
  for (const ent of KNOWN_ENTITIES) {
    if (lower.includes(ent)) {
      entities.push(ent.replace(/\s+/g, "-"));
    }
  }
  // Also extract capitalized brand/company names from the headline (first line)
  const firstLine = text.split(/\r?\n/)[0] ?? "";
  for (const b of extractDynamicBrands(firstLine)) {
    entities.push(b);
  }

  const topics: string[] = [];
  if (/(price|pricing|hike|increase|rate card|cost|कीमत|निचले|गिरावट|नरमी|mwh)/i.test(lower)) topics.push("pricing");
  if (/(ais-156|ais 156|is 17855|bis|draft|amendment|notification|consultation|regulation|clause|deadline)/i.test(lower)) {
    topics.push("regulation");
  }
  if (/(thermal|runaway|safety|recall|defect|batch|temperature|venting|vp-2611)/i.test(lower)) topics.push("safety");
  if (/(solid-state|breakthrough|prototype|range|2x)/i.test(lower)) topics.push("tech_claim");
  if (/(oem|dropping|supplier|vendor|pack supplier)/i.test(lower)) topics.push("oem_supplier");
  if (/(factory|plant|parcel|land|gigafactory|facility|commissioning)/i.test(lower)) topics.push("capacity");
  if (/(lithium|लिथियम)/i.test(lower)) topics.push("lithium");

  const numbers = Array.from(lower.matchAll(/\b\d+(?:\.\d+)?\s*(?:%|mwh|kwh|mm|days|x|crore|lakh)\b/gi)).map((m) =>
    m[0].replace(/\s+/g, "").toLowerCase(),
  );

  return {
    entities: Array.from(new Set(entities)),
    topics: Array.from(new Set(topics)),
    numbers: Array.from(new Set(numbers)),
  };
}

export function jaccardSimilarity(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function isCorrectionLikeDocument(title: string, body: string): boolean {
  const combined = `${title}\n${body}`.toLowerCase();
  return /\b(correction|corrigendum|clarifying earlier|clarification|retracted|retraction|revised|instead of|not 8%|supersedes)\b/i.test(
    combined,
  );
}

export interface ClusterMatchCandidate {
  readonly storyId: string;
  readonly score: number;
  readonly decision: "merge" | "review" | "separate";
  readonly relationshipType: StoryRelationshipType;
  readonly rationale: string;
  readonly sharedEntities: string[];
  readonly sharedTopics: string[];
}

export function scoreArticleAgainstStory(
  article: Pick<ArticleRecord, "title" | "body_text" | "published_at" | "first_seen_at">,
  story: Pick<StoryRecord, "id" | "title" | "canonical_summary" | "category" | "first_seen_at" | "last_updated_at">,
  storyArticlesText: string,
): ClusterMatchCandidate {
  const artText = `${article.title}\n${article.body_text}`;
  const stText = `${story.title}\n${story.canonical_summary}\n${storyArticlesText}`;

  const artMeta = extractEntitiesAndTopics(artText);
  const stMeta = extractEntitiesAndTopics(stText);

  const sharedEntities = artMeta.entities.filter((e) => stMeta.entities.includes(e));
  const sharedTopics = artMeta.topics.filter((t) => stMeta.topics.includes(t));

  const titleTokensA = tokenizeNormalized(article.title);
  const titleTokensB = tokenizeNormalized(story.title);
  const titleSim = jaccardSimilarity(titleTokensA, titleTokensB);

  const bodyTokensA = tokenizeNormalized(artText);
  const bodyTokensB = tokenizeNormalized(stText);
  const bodySim = jaccardSimilarity(bodyTokensA, bodyTokensB);

  // Guardrail: Sharing ONLY a company name (e.g., Voltara pricing vs Voltara new factory)
  // without a shared topic/event predicate must NOT merge.
  const hasCompanyOnlyOverlap =
    sharedEntities.length > 0 && sharedTopics.length === 0 && titleSim < 0.25 && bodySim < 0.22;

  if (hasCompanyOnlyOverlap) {
    return {
      storyId: story.id,
      score: Number((bodySim * 0.4).toFixed(3)),
      decision: "separate",
      relationshipType: "background",
      rationale: `Shares entity (${sharedEntities.join(", ")}) but represents a distinct event/topic.`,
      sharedEntities,
      sharedTopics,
    };
  }

  let score = titleSim * 0.42 + bodySim * 0.28;
  if (sharedEntities.length > 0 && sharedTopics.length > 0) {
    score += 0.34;
  } else if (sharedEntities.length > 0) {
    score += 0.12;
  }

  const artNums = new Set(artMeta.numbers);
  const stNums = new Set(stMeta.numbers);
  const hasNumberConflict =
    sharedEntities.length > 0 &&
    sharedTopics.length > 0 &&
    artNums.size > 0 &&
    stNums.size > 0 &&
    Array.from(artNums).some((n) => !stNums.has(n));

  const isCorrection = isCorrectionLikeDocument(article.title, article.body_text);
  const isRetraction = /\b(retract|retracted|retraction|withdrawn)\b/i.test(artText);

  let relationshipType: StoryRelationshipType = "repetition";
  if (isCorrection && sharedEntities.length > 0) {
    relationshipType = "correction";
    score = Math.max(score, 0.88);
  } else if (isRetraction && sharedEntities.length > 0) {
    relationshipType = "correction";
    score = Math.max(score, 0.85);
  } else if (hasNumberConflict) {
    relationshipType = "contradiction";
  } else if (/unnamed sources|sources say|sources familiar/i.test(artText) && /unnamed sources|sources say/i.test(stText)) {
    relationshipType = "repetition";
  } else if (sharedEntities.length > 0 && sharedTopics.length > 0) {
    relationshipType = "corroboration";
  }

  const clampedScore = Math.min(1, Number(score.toFixed(3)));
  let decision: "merge" | "review" | "separate" = "separate";
  if (
    clampedScore >= 0.45 ||
    titleSim >= 0.35 ||
    (sharedEntities.length > 0 && sharedTopics.length > 0 && titleSim >= 0.18) ||
    (sharedEntities.length >= 2 && titleSim >= 0.2)
  ) {
    decision = "merge";
  } else if (clampedScore >= 0.32 && sharedEntities.length > 0) {
    decision = "review";
  }

  const rationale = [
    sharedEntities.length ? `Shared entities: ${sharedEntities.join(", ")}` : "No shared primary entity",
    sharedTopics.length ? `Shared topics: ${sharedTopics.join(", ")}` : "Distinct topic",
    `Title similarity ${(titleSim * 100).toFixed(0)}%, body overlap ${(bodySim * 100).toFixed(0)}%`,
    hasNumberConflict ? "Conflicting figures detected" : null,
    isCorrection ? "Explicit correction notice detected" : null,
  ]
    .filter(Boolean)
    .join("; ");

  return {
    storyId: story.id,
    score: clampedScore,
    decision,
    relationshipType,
    rationale,
    sharedEntities,
    sharedTopics,
  };
}

export function findBestStoryMatch(
  db: DatabaseSync,
  organizationId: string,
  article: ArticleRecord,
): ClusterMatchCandidate | null {
  const stories = db
    .prepare("SELECT * FROM stories WHERE organization_id = ? ORDER BY last_updated_at DESC")
    .all(organizationId) as unknown as StoryRecord[];

  let best: ClusterMatchCandidate | null = null;
  for (const story of stories) {
    const linked = db
      .prepare(
        `SELECT a.title, a.body_text FROM story_articles sa
         JOIN articles a ON a.id = sa.article_id
         WHERE sa.story_id = ?`,
      )
      .all(story.id) as unknown as Array<{ title: string; body_text: string }>;
    const combinedText = linked.map((l) => `${l.title}\n${l.body_text}`).join("\n");
    const candidate = scoreArticleAgainstStory(article, story, combinedText);
    if (candidate.decision !== "separate" && (!best || candidate.score > best.score)) {
      best = candidate;
    }
  }
  return best;
}

export function mergeDuplicateStoriesInDb(db: DatabaseSync, organizationId: string): number {
  const stories = db
    .prepare(
      `SELECT * FROM stories
       WHERE organization_id = ? AND is_demo_data = 0
       ORDER BY relevance_score DESC, last_updated_at DESC`,
    )
    .all(organizationId) as unknown as StoryRecord[];

  const deletedIds = new Set<string>();
  let mergedCount = 0;

  for (let i = 0; i < stories.length; i++) {
    const primary = stories[i]!;
    if (deletedIds.has(primary.id)) continue;

    const primaryMeta = extractEntitiesAndTopics(`${primary.title}\n${primary.canonical_summary}`);
    const primaryTitleTokens = tokenizeNormalized(primary.title);

    for (let j = i + 1; j < stories.length; j++) {
      const dup = stories[j]!;
      if (deletedIds.has(dup.id)) continue;

      const dupMeta = extractEntitiesAndTopics(`${dup.title}\n${dup.canonical_summary}`);
      const dupTitleTokens = tokenizeNormalized(dup.title);
      const sharedEntities = primaryMeta.entities.filter((e) => dupMeta.entities.includes(e));
      const titleSim = jaccardSimilarity(primaryTitleTokens, dupTitleTokens);

      const shouldMerge =
        titleSim >= 0.35 ||
        (sharedEntities.length >= 1 && titleSim >= 0.2) ||
        (sharedEntities.length >= 2 && jaccardSimilarity(primaryMeta.topics, dupMeta.topics) >= 0.5);

      if (!shouldMerge) continue;

      // Move articles, claims, events, regulatory items from dup -> primary
      const dupArticles = db
        .prepare("SELECT * FROM story_articles WHERE story_id = ?")
        .all(dup.id) as unknown as Array<{ article_id: string; similarity_score: number; rationale: string; created_at: string }>;

      for (const da of dupArticles) {
        const exists = db
          .prepare("SELECT 1 FROM story_articles WHERE story_id = ? AND article_id = ?")
          .get(primary.id, da.article_id);
        if (!exists) {
          db.prepare(
            `INSERT INTO story_articles (story_id, article_id, relationship_type, similarity_score, rationale, created_at)
             VALUES (?, ?, 'corroboration', ?, ?, ?)`,
          ).run(primary.id, da.article_id, da.similarity_score, "Merged same-brand / same-story coverage.", da.created_at);
        }
      }

      db.prepare("UPDATE claims SET story_id = ? WHERE story_id = ?").run(primary.id, dup.id);
      db.prepare("UPDATE story_events SET story_id = ? WHERE story_id = ?").run(primary.id, dup.id);
      db.prepare("UPDATE regulatory_items SET story_id = ? WHERE story_id = ?").run(primary.id, dup.id);
      db.prepare("DELETE FROM stories WHERE id = ?").run(dup.id);

      deletedIds.add(dup.id);
      mergedCount++;
    }
  }

  return mergedCount;
}

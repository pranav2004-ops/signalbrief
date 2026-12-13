import type { DatabaseSync } from "node:sqlite";
import { withTransaction } from "../database/connection.js";
import {
  appendAuditLog,
  createId,
  findArticleByCanonicalOrHash,
  getSource,
  insertArticle,
  insertArticlePages,
  nowIso,
  recordSourceFetchStatus,
} from "../database/repositories.js";
import type { ArticleRecord } from "../domain/types.js";
import {
  buildDeterministicHindiSummary,
  computeContentHash,
  computeTitleHash,
  extractIndianNumbersAndAmounts,
} from "../normalization/normalize.js";
import { HtmlAdapter } from "./adapters/html-adapter.js";
import { PdfAdapter } from "./adapters/pdf-adapter.js";
import { RssAdapter } from "./adapters/rss-adapter.js";
import { TelegramPublicAdapter } from "./adapters/telegram-public-adapter.js";
import type { SafeFetchOptions } from "./security.js";
import type { RawDocument, SourceConfig } from "./types.js";

const activeIngestionLocks = new Set<string>();

export interface PersistDocumentOutcome {
  readonly status: "inserted" | "duplicate_skipped" | "updated";
  readonly article: ArticleRecord;
  readonly previousContentHash?: string;
}

export function persistRawDocument(
  db: DatabaseSync,
  doc: RawDocument,
  options: { isDemoData?: boolean } = {},
): PersistDocumentOutcome {
  return withTransaction(db, () => {
    const contentHash = computeContentHash(doc.title, doc.bodyText);
    const titleHash = computeTitleHash(doc.title);

    // Check by canonical URL first (to distinguish duplicate vs updated body)
    const byUrl = db
      .prepare("SELECT * FROM articles WHERE canonical_url = ? LIMIT 1")
      .get(doc.canonicalUrl) as unknown as ArticleRecord | undefined;

    if (byUrl) {
      if (byUrl.content_hash === contentHash) {
        return { status: "duplicate_skipped", article: byUrl };
      }

      // Same URL, changed content -> preserve snapshot and update article!
      db.prepare(
        `INSERT INTO article_snapshots (id, article_id, title, body_text, content_hash, captured_at, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        createId("snap"),
        byUrl.id,
        byUrl.title,
        byUrl.body_text,
        byUrl.content_hash,
        nowIso(),
        "content_updated_at_source",
      );

      const hindiMeta =
        doc.originalLanguage === "hi" || doc.originalLanguage === "hi-en"
          ? buildDeterministicHindiSummary(doc.title, doc.bodyText)
          : { translatedTitle: null, translatedSummary: null };

      db.prepare(
        `UPDATE articles
         SET title = ?, body_text = ?, content_hash = ?, title_hash = ?,
             translated_title = COALESCE(?, translated_title),
             translated_summary = COALESCE(?, translated_summary),
             fetched_at = ?, extraction_status = ?, extraction_quality = ?,
             metadata_json = ?
         WHERE id = ?`,
      ).run(
        doc.title,
        doc.bodyText,
        contentHash,
        titleHash,
        hindiMeta.translatedTitle,
        hindiMeta.translatedSummary,
        doc.fetchedAt,
        doc.extractionStatus,
        doc.extractionQuality,
        JSON.stringify({
          ...doc.metadata,
          indianNumbers: extractIndianNumbersAndAmounts(`${doc.title}\n${doc.bodyText}`),
        }),
        byUrl.id,
      );

      const updated = db.prepare("SELECT * FROM articles WHERE id = ?").get(byUrl.id) as unknown as ArticleRecord;
      appendAuditLog(db, {
        actor: "ingestion",
        event_type: "article_updated_snapshot_captured",
        entity_type: "article",
        entity_id: updated.id,
        details: { previousContentHash: byUrl.content_hash, newContentHash: contentHash },
      });

      return { status: "updated", article: updated, previousContentHash: byUrl.content_hash };
    }

    // Check by content hash across different URLs (exact content duplicate on another URL / repost)
    const byHash = findArticleByCanonicalOrHash(db, doc.canonicalUrl, contentHash);
    if (byHash) {
      appendAuditLog(db, {
        actor: "ingestion",
        event_type: "exact_content_duplicate_skipped",
        entity_type: "article",
        entity_id: byHash.id,
        details: { duplicateUrl: doc.canonicalUrl, contentHash },
      });
      return { status: "duplicate_skipped", article: byHash };
    }

    const hindiMeta =
      doc.originalLanguage === "hi" || doc.originalLanguage === "hi-en"
        ? buildDeterministicHindiSummary(doc.title, doc.bodyText)
        : { translatedTitle: null, translatedSummary: null };

    const articleId = createId("art");
    const inserted = insertArticle(db, {
      id: articleId,
      source_id: doc.sourceId,
      canonical_url: doc.canonicalUrl,
      original_url: doc.originalUrl,
      title: doc.title,
      body_text: doc.bodyText,
      original_language: doc.originalLanguage,
      translated_title: hindiMeta.translatedTitle,
      translated_summary: hindiMeta.translatedSummary,
      author: doc.author,
      published_at: doc.publishedAt,
      first_seen_at: doc.fetchedAt,
      fetched_at: doc.fetchedAt,
      content_hash: contentHash,
      title_hash: titleHash,
      metadata_json: JSON.stringify({
        ...doc.metadata,
        indianNumbers: extractIndianNumbersAndAmounts(`${doc.title}\n${doc.bodyText}`),
      }),
      extraction_status: doc.extractionStatus,
      extraction_quality: doc.extractionQuality,
      is_paywalled: doc.isPaywalled ? 1 : 0,
      is_retracted: 0,
      is_demo_data: options.isDemoData ? 1 : 0,
    });

    if (doc.pages && doc.pages.length > 0) {
      insertArticlePages(
        db,
        doc.pages.map((p) => ({
          id: createId("pg"),
          article_id: inserted.id,
          page_number: p.pageNumber,
          section_heading: p.sectionHeading,
          text_content: p.textContent,
          tables_json: JSON.stringify(p.tables),
          is_ocr: p.isOcr ? 1 : 0,
          extraction_quality: p.extractionQuality,
        })),
      );
    }

    appendAuditLog(db, {
      actor: "ingestion",
      event_type: "article_ingested",
      entity_type: "article",
      entity_id: inserted.id,
      details: { sourceId: doc.sourceId, canonicalUrl: doc.canonicalUrl, language: doc.originalLanguage },
    });

    return { status: "inserted", article: inserted };
  });
}

export async function runSourceIngestion(
  db: DatabaseSync,
  sourceId: string,
  options: {
    runId?: string;
    fetchOptions?: SafeFetchOptions;
  } = {},
): Promise<{
  ok: boolean;
  skippedConcurrent?: boolean;
  notModified?: boolean;
  insertedCount: number;
  updatedCount: number;
  duplicateCount: number;
  articleIds: string[];
  error?: string;
}> {
  if (activeIngestionLocks.has(sourceId)) {
    return {
      ok: false,
      skippedConcurrent: true,
      insertedCount: 0,
      updatedCount: 0,
      duplicateCount: 0,
      articleIds: [],
      error: `Concurrent ingestion already running for source ${sourceId}`,
    };
  }

  const source = getSource(db, sourceId);
  if (!source) {
    return {
      ok: false,
      insertedCount: 0,
      updatedCount: 0,
      duplicateCount: 0,
      articleIds: [],
      error: `Source not found: ${sourceId}`,
    };
  }

  activeIngestionLocks.add(sourceId);
  const startMs = Date.now();
  try {
    const config: SourceConfig = {
      id: source.id,
      organizationId: source.organization_id,
      name: source.name,
      sourceType: source.source_type,
      url: source.url,
      feedUrl: source.feed_url,
      language: source.language,
      etag: source.etag,
      lastModified: source.last_modified,
      lastCursor: source.last_cursor,
      pollIntervalMinutes: source.poll_interval_minutes,
    };

    const adapter =
      source.source_type === "rss"
        ? new RssAdapter(options.fetchOptions)
        : source.source_type === "pdf"
          ? new PdfAdapter(options.fetchOptions)
          : source.source_type === "telegram_public"
            ? new TelegramPublicAdapter(options.fetchOptions)
            : new HtmlAdapter(options.fetchOptions);

    const validation = await adapter.validate(config);
    if (!validation.valid) {
      const errMsg = validation.errors.join("; ");
      recordSourceFetchStatus(db, {
        sourceId,
        runId: options.runId,
        ok: false,
        errorMessage: errMsg,
        durationMs: Date.now() - startMs,
      });
      return {
        ok: false,
        insertedCount: 0,
        updatedCount: 0,
        duplicateCount: 0,
        articleIds: [],
        error: errMsg,
      };
    }

    const res = await adapter.fetch(config, source.last_cursor ?? undefined);
    if (!res.ok) {
      recordSourceFetchStatus(db, {
        sourceId,
        runId: options.runId,
        ok: false,
        httpStatus: res.httpStatus,
        errorMessage: res.error ?? "Fetch error",
        durationMs: Date.now() - startMs,
      });
      return {
        ok: false,
        insertedCount: 0,
        updatedCount: 0,
        duplicateCount: 0,
        articleIds: [],
        error: res.error,
      };
    }

    if (res.notModified) {
      recordSourceFetchStatus(db, {
        sourceId,
        runId: options.runId,
        ok: true,
        httpStatus: 304,
        itemsFound: 0,
        itemsNew: 0,
        etag: res.etag,
        lastModified: res.lastModified,
        lastCursor: res.nextCursor,
        durationMs: Date.now() - startMs,
      });
      return {
        ok: true,
        notModified: true,
        insertedCount: 0,
        updatedCount: 0,
        duplicateCount: 0,
        articleIds: [],
      };
    }

    let insertedCount = 0;
    let updatedCount = 0;
    let duplicateCount = 0;
    const articleIds: string[] = [];

    for (const doc of res.documents) {
      const outcome = persistRawDocument(db, doc, { isDemoData: source.is_demo_data === 1 });
      if (outcome.status === "inserted") {
        insertedCount++;
        articleIds.push(outcome.article.id);
      } else if (outcome.status === "updated") {
        updatedCount++;
        articleIds.push(outcome.article.id);
      } else {
        duplicateCount++;
      }
    }

    recordSourceFetchStatus(db, {
      sourceId,
      runId: options.runId,
      ok: true,
      httpStatus: res.httpStatus,
      itemsFound: res.documents.length,
      itemsNew: insertedCount + updatedCount,
      etag: res.etag,
      lastModified: res.lastModified,
      lastCursor: res.nextCursor,
      durationMs: Date.now() - startMs,
    });

    return {
      ok: true,
      notModified: false,
      insertedCount,
      updatedCount,
      duplicateCount,
      articleIds,
    };
  } finally {
    activeIngestionLocks.delete(sourceId);
  }
}

import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { HtmlAdapter } from "@server/ingestion/adapters/html-adapter";
import { buildManualDocument, parseForwardedNewsletterOrSlackExport } from "@server/ingestion/adapters/manual-adapter";
import { extractPdfFromBuffer, PdfAdapter, validatePdfUpload } from "@server/ingestion/adapters/pdf-adapter";
import { RssAdapter } from "@server/ingestion/adapters/rss-adapter";
import { TelegramPublicAdapter } from "@server/ingestion/adapters/telegram-public-adapter";
import { persistRawDocument } from "@server/ingestion/service";
import { processArticleIntoIntelligenceAsync } from "@server/pipeline/orchestrator";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const db = getInitializedDb();
  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const orgId = String(formData.get("organizationId") ?? resolveOrgId(null));
      const titleOverride = String(formData.get("title") ?? "").trim() || undefined;
      if (!(file instanceof File)) {
        return NextResponse.json({ ok: false, error: "PDF file is required" }, { status: 400 });
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const validation = validatePdfUpload({ filename: file.name, mimeType: file.type, bytes });
      if (!validation.ok) {
        return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
      }

      const isVercel = process.env.VERCEL === "1" || process.env.VERCEL === "true";
      const uploadsDir = isVercel ? join(tmpdir(), "signalbrief-uploads") : join(process.cwd(), "data", "uploads");
      mkdirSync(uploadsDir, { recursive: true });
      const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const storedPath = isVercel ? join(uploadsDir, safeName) : join("data", "uploads", safeName);
      writeFileSync(isVercel ? storedPath : join(process.cwd(), storedPath), bytes);

      const doc = await extractPdfFromBuffer({
        bytes,
        filename: file.name,
        sourceId: "src_gov_safety_pdf",
        originalUrl: `https://signalbrief.local/uploads/${safeName}`,
        titleOverride,
        mimeType: file.type,
      });

      const docWithPath = {
        ...doc,
        metadata: { ...doc.metadata, storedPdfPath: storedPath, userSupplied: true },
      };

      const persisted = persistRawDocument(db, docWithPath);
      const clustered = await processArticleIntoIntelligenceAsync(db, orgId, persisted.article, { useLlm: true });
      return NextResponse.json({
        ok: true,
        article: persisted.article,
        storyId: clustered.storyId,
        status: persisted.status,
        llmEnriched: clustered.llmEnriched,
      });
    }

    const body = (await request.json()) as {
      mode: "url" | "text";
      organizationId?: string;
      url?: string;
      sourceType?: "html" | "rss" | "pdf";
      title?: string;
      bodyText?: string;
    };

    const orgId = body.organizationId ?? resolveOrgId(null);

    if (body.mode === "url") {
      if (!body.url) return NextResponse.json({ ok: false, error: "url is required" }, { status: 400 });
      const targetUrl = body.url.trim();
      const sType =
        body.sourceType ??
        (/(?:^|\.)t\.me\//i.test(targetUrl)
          ? "telegram_public"
          : targetUrl.toLowerCase().endsWith(".pdf")
            ? "pdf"
            : "html");
      const adapter =
        sType === "rss"
          ? new RssAdapter()
          : sType === "pdf"
            ? new PdfAdapter()
            : sType === "telegram_public"
              ? new TelegramPublicAdapter()
              : new HtmlAdapter();
      const res = await adapter.fetch({
        id: "src_industry_portal",
        organizationId: orgId,
        name: "Manual URL",
        sourceType: sType,
        url: targetUrl,
        feedUrl: sType === "rss" ? targetUrl : null,
      });
      if (!res.ok || res.documents.length === 0) {
        return NextResponse.json({ ok: false, error: res.error ?? "Failed to ingest URL" }, { status: 400 });
      }
      const persisted = persistRawDocument(db, res.documents[0]!);
      const clustered = await processArticleIntoIntelligenceAsync(db, orgId, persisted.article, { useLlm: true });
      return NextResponse.json({
        ok: true,
        article: persisted.article,
        storyId: clustered.storyId,
        status: persisted.status,
        llmEnriched: clustered.llmEnriched,
      });
    }

    // Manual text paste / forwarded newsletter / Slack JSON export
    if (!body.bodyText) {
      return NextResponse.json({ ok: false, error: "bodyText is required" }, { status: 400 });
    }
    const docs = parseForwardedNewsletterOrSlackExport({
      rawPayload: body.bodyText,
      sourceId: "src_industry_portal",
      fallbackTitle: body.title,
      url: body.url,
    });
    if (docs.length === 0) {
      return NextResponse.json({ ok: false, error: "No valid content found in pasted input" }, { status: 400 });
    }
    const persisted = persistRawDocument(db, docs[0]!);
    const clustered = await processArticleIntoIntelligenceAsync(db, orgId, persisted.article, { useLlm: true });
    for (const extra of docs.slice(1, 10)) {
      const p = persistRawDocument(db, extra);
      await processArticleIntoIntelligenceAsync(db, orgId, p.article, { useLlm: false });
    }
    return NextResponse.json({
      ok: true,
      article: persisted.article,
      storyId: clustered.storyId,
      status: persisted.status,
      ingestedCount: docs.length,
      llmEnriched: clustered.llmEnriched,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}

import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";
import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { getArticle } from "@server/database/repositories";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ articleId: string }> }) {
  const { articleId } = await context.params;
  const db = getInitializedDb();
  const article = getArticle(db, articleId);
  if (!article) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  let pdfPath: string | null = null;
  try {
    const meta = JSON.parse(article.metadata_json || "{}") as { storedPdfPath?: string; filename?: string };
    if (meta.storedPdfPath) {
      const allowedDirs = [
        resolve(process.cwd(), "data", "uploads"),
        resolve(tmpdir(), "signalbrief-uploads"),
      ];
      const candidate = resolve(process.cwd(), meta.storedPdfPath);
      if (allowedDirs.some((dir) => candidate.startsWith(dir + sep)) && existsSync(candidate)) {
        pdfPath = candidate;
      }
    }
  } catch {
    pdfPath = null;
  }

  if (!pdfPath && article.canonical_url.includes("bis-draft-battery-safety-amendment-2026.pdf")) {
    const demoPdf = resolve(process.cwd(), "data", "demo", "bis-draft-battery-safety-amendment-2026.pdf");
    if (existsSync(demoPdf)) {
      pdfPath = demoPdf;
    }
  }

  if (!pdfPath) {
    return NextResponse.json({ error: "Binary PDF file not available locally for this document" }, { status: 404 });
  }

  const bytes = readFileSync(pdfPath);
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": "inline; filename=\"signalbrief-document.pdf\"",
      "Cache-Control": "no-store",
    },
  });
}

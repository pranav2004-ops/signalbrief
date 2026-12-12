import { NextResponse } from "next/server";
import { getInitializedDb } from "@/lib/server-db";
import { getArticle, getArticlePages } from "@server/database/repositories";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ articleId: string }> }) {
  const { articleId } = await context.params;
  const db = getInitializedDb();
  const article = getArticle(db, articleId);
  if (!article) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }
  const pages = getArticlePages(db, articleId);
  return NextResponse.json({
    article: {
      id: article.id,
      title: article.title,
      canonicalUrl: article.canonical_url,
      extractionStatus: article.extraction_status,
      extractionQuality: article.extraction_quality,
      isDemoData: article.is_demo_data === 1,
    },
    pages,
  });
}

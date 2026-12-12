import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { getArticlePages, listRegulatoryItems } from "@server/database/repositories";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();
  const items = listRegulatoryItems(db, orgId).map((item) => ({
    ...item,
    relevantSections: JSON.parse(item.relevant_sections_json || "[]"),
    pageCount: getArticlePages(db, item.article_id).length,
  }));
  return NextResponse.json({ items });
}

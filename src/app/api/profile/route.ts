import { NextResponse } from "next/server";
import { getInitializedDb, resolveOrgId } from "@/lib/server-db";
import { getOrganization, listOrganizations, listTopics, nowIso } from "@server/database/repositories";
import { RelevanceWeightsSchema } from "@server/domain/types";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orgId = resolveOrgId(url.searchParams);
  const db = getInitializedDb();
  const org = getOrganization(db, orgId) ?? listOrganizations(db)[0];
  const organizations = listOrganizations(db);
  const topics = org ? listTopics(db, org.id) : [];
  return NextResponse.json({ org, organizations, topics });
}

export async function PATCH(request: Request) {
  const body = (await request.json()) as {
    organizationId: string;
    name?: string;
    procurement_profile?: string;
    suppliers?: string[];
    competitors?: string[];
    ignored_topics?: string[];
    preferred_briefing_length?: string;
    weights?: unknown;
  };
  if (!body.organizationId) {
    return NextResponse.json({ error: "organizationId is required" }, { status: 400 });
  }
  const db = getInitializedDb();
  const org = getOrganization(db, body.organizationId);
  if (!org) return NextResponse.json({ error: "Organization not found" }, { status: 404 });

  const ts = nowIso();
  if (body.weights !== undefined) {
    const parsed = RelevanceWeightsSchema.safeParse(body.weights);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid weights" }, { status: 400 });
    }
    db.prepare("UPDATE organizations SET relevance_weights_json = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(parsed.data),
      ts,
      org.id,
    );
  }

  db.prepare(
    `UPDATE organizations
     SET name = COALESCE(?, name),
         procurement_profile = COALESCE(?, procurement_profile),
         suppliers_json = COALESCE(?, suppliers_json),
         competitors_json = COALESCE(?, competitors_json),
         ignored_topics_json = COALESCE(?, ignored_topics_json),
         preferred_briefing_length = COALESCE(?, preferred_briefing_length),
         updated_at = ?
     WHERE id = ?`,
  ).run(
    body.name ?? null,
    body.procurement_profile ?? null,
    body.suppliers ? JSON.stringify(body.suppliers) : null,
    body.competitors ? JSON.stringify(body.competitors) : null,
    body.ignored_topics ? JSON.stringify(body.ignored_topics) : null,
    body.preferred_briefing_length ?? null,
    ts,
    org.id,
  );

  return NextResponse.json({ ok: true, org: getOrganization(db, org.id) });
}

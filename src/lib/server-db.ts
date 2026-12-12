import { getDb } from "@server/database/connection";
import { listOrganizations } from "@server/database/repositories";
import { seedProfilesAndSources } from "@server/demo/seed";
import { DEMO_ORG_ID } from "@server/demo/sources";

export function getInitializedDb() {
  const db = getDb();
  const orgs = listOrganizations(db);
  if (orgs.length === 0) {
    seedProfilesAndSources(db);
  }
  return db;
}

export function resolveOrgId(searchParams?: URLSearchParams | null): string {
  const requested = searchParams?.get("orgId")?.trim();
  return requested && requested.length > 0 ? requested : DEMO_ORG_ID;
}

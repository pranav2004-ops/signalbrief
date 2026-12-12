import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Fetch exact claim-to-source evidence passages, page numbers, section headings, and source independence groups for a story or claim.",
  inputSchema: z.object({
    storyId: z.string().optional(),
    claimId: z.string().optional(),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    evidence: z.array(
      z.object({
        claimId: z.string(),
        claimText: z.string(),
        claimStatus: z.string(),
        articleTitle: z.string(),
        sourceName: z.string(),
        authorityTier: z.string(),
        canonicalUrl: z.string(),
        quotedText: z.string(),
        pageNumber: z.number().nullable(),
        sectionHeading: z.string().nullable(),
        evidenceType: z.string(),
        sourceIndependenceGroup: z.string(),
        upstreamOrigin: z.string().nullable(),
        independenceConfidence: z.string(),
      }),
    ),
  }),
  async execute({ storyId, claimId }) {
    const { getDb } = await import("../../server/database/connection.js");

    const db = getDb();
    let rows: Array<{
      claim_id: string;
      claim_text: string;
      claim_status: string;
      article_title: string;
      source_name: string;
      authority_tier: string;
      canonical_url: string;
      quoted_text: string;
      page_number: number | null;
      section_heading: string | null;
      evidence_type: string;
      source_independence_group: string;
      upstream_origin: string | null;
      independence_confidence: string;
    }> = [];

    if (claimId) {
      rows = db
        .prepare(
          `SELECT ce.*, c.claim_text, c.claim_status, a.title AS article_title, a.canonical_url, s.name AS source_name, s.authority_tier
           FROM claim_evidence ce
           JOIN claims c ON c.id = ce.claim_id
           JOIN articles a ON a.id = ce.article_id
           JOIN sources s ON s.id = a.source_id
           WHERE ce.claim_id = ?`,
        )
        .all(claimId) as typeof rows;
    } else if (storyId) {
      rows = db
        .prepare(
          `SELECT ce.*, c.claim_text, c.claim_status, a.title AS article_title, a.canonical_url, s.name AS source_name, s.authority_tier
           FROM claim_evidence ce
           JOIN claims c ON c.id = ce.claim_id
           JOIN articles a ON a.id = ce.article_id
           JOIN sources s ON s.id = a.source_id
           WHERE c.story_id = ?
           ORDER BY ce.created_at ASC`,
        )
        .all(storyId) as typeof rows;
    }

    return {
      ok: true,
      evidence: rows.map((r) => ({
        claimId: r.claim_id,
        claimText: r.claim_text,
        claimStatus: r.claim_status,
        articleTitle: r.article_title,
        sourceName: r.source_name,
        authorityTier: r.authority_tier,
        canonicalUrl: r.canonical_url,
        quotedText: r.quoted_text,
        pageNumber: r.page_number,
        sectionHeading: r.section_heading,
        evidenceType: r.evidence_type,
        sourceIndependenceGroup: r.source_independence_group,
        upstreamOrigin: r.upstream_origin,
        independenceConfidence: r.independence_confidence,
      })),
    };
  },
});

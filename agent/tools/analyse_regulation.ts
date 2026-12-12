import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description: "Analyse a regulatory article or PDF for document status (draft/final/amended), deterministic comment deadline, affected products/entities, exemptions, and page-level clause citations.",
  inputSchema: z.object({
    articleId: z.string().optional().describe("Specific article ID to analyse; if omitted, returns stored regulatory items"),
    organizationId: z.string().min(1).default("org_voltpack_demo"),
  }),
  outputSchema: z.object({
    ok: z.boolean(),
    items: z.array(
      z.object({
        id: z.string(),
        storyId: z.string(),
        articleId: z.string(),
        title: z.string(),
        issuingAuthority: z.string(),
        documentType: z.string(),
        documentStatus: z.string(),
        documentNumber: z.string().nullable(),
        publicationDate: z.string().nullable(),
        commentDeadline: z.string().nullable(),
        commentDeadlineRaw: z.string().nullable(),
        commentDeadlineBasis: z.string().nullable(),
        deadlineConfidence: z.string(),
        applicability: z.string(),
        exemptions: z.string().nullable(),
        relevantSections: z.array(
          z.object({
            pageNumber: z.number().nullable(),
            sectionHeading: z.string(),
            clause: z.string(),
            excerpt: z.string(),
          }),
        ),
        extractionLimitations: z.string().nullable(),
        sourceUrl: z.string(),
      }),
    ),
  }),
  async execute({ articleId, organizationId }) {
    const { getDb } = await import("../../server/database/connection.js");
    const { getArticle, getArticlePages, listRegulatoryItems } = await import("../../server/database/repositories.js");
    const { extractRegulatoryItem } = await import("../../server/regulatory/analyzer.js");

    const db = getDb();
    if (articleId) {
      const article = getArticle(db, articleId);
      if (!article) return { ok: false, items: [] };
      const existing = db
        .prepare("SELECT * FROM regulatory_items WHERE article_id = ? LIMIT 1")
        .get(articleId) as unknown as ReturnType<typeof listRegulatoryItems>[number] | undefined;

      const item =
        existing ??
        extractRegulatoryItem({
          storyId: "ad_hoc",
          article,
          pages: getArticlePages(db, articleId),
        });

      return {
        ok: true,
        items: [
          {
            id: item.id,
            storyId: item.story_id,
            articleId: item.article_id,
            title: item.title,
            issuingAuthority: item.issuing_authority,
            documentType: item.document_type,
            documentStatus: item.document_status,
            documentNumber: item.document_number,
            publicationDate: item.publication_date,
            commentDeadline: item.comment_deadline,
            commentDeadlineRaw: item.comment_deadline_raw,
            commentDeadlineBasis: item.comment_deadline_basis,
            deadlineConfidence: item.deadline_confidence,
            applicability: item.applicability,
            exemptions: item.exemptions,
            relevantSections: JSON.parse(item.relevant_sections_json),
            extractionLimitations: item.extraction_limitations,
            sourceUrl: item.source_url,
          },
        ],
      };
    }

    const items = listRegulatoryItems(db, organizationId).map((item) => ({
      id: item.id,
      storyId: item.story_id,
      articleId: item.article_id,
      title: item.title,
      issuingAuthority: item.issuing_authority,
      documentType: item.document_type,
      documentStatus: item.document_status,
      documentNumber: item.document_number,
      publicationDate: item.publication_date,
      commentDeadline: item.comment_deadline,
      commentDeadlineRaw: item.comment_deadline_raw,
      commentDeadlineBasis: item.comment_deadline_basis,
      deadlineConfidence: item.deadline_confidence,
      applicability: item.applicability,
      exemptions: item.exemptions,
      relevantSections: JSON.parse(item.relevant_sections_json),
      extractionLimitations: item.extraction_limitations,
      sourceUrl: item.source_url,
    }));

    return { ok: true, items };
  },
});

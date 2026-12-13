"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, FileSearch } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";

interface RegulatoryItemView {
  id: string;
  story_id: string;
  article_id: string;
  issuing_authority: string;
  document_type: string;
  document_status: string;
  document_number: string | null;
  title: string;
  publication_date: string | null;
  effective_date: string | null;
  comment_deadline: string | null;
  comment_deadline_raw: string | null;
  comment_deadline_basis: string | null;
  deadline_confidence: string;
  applicability: string;
  affected_products: string;
  affected_geographies: string;
  affected_entities: string;
  exemptions: string | null;
  transition_period: string | null;
  relevantSections: Array<{ pageNumber: number | null; sectionHeading: string; clause: string; excerpt: string }>;
  extraction_limitations: string | null;
  source_url: string;
  pageCount: number;
}

interface PageRow {
  page_number: number;
  section_heading: string | null;
  text_content: string;
  is_ocr: number;
  extraction_quality: string;
}

export default function RegulationsPage() {
  const { orgId, refreshTick } = useSignalBrief();
  const [items, setItems] = useState<RegulatoryItemView[]>([]);
  const [selectedItem, setSelectedItem] = useState<RegulatoryItemView | null>(null);
  const [pages, setPages] = useState<PageRow[]>([]);
  const [activePageNum, setActivePageNum] = useState<number>(22);

  useEffect(() => {
    fetch(`/api/regulations?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => {
        const list = (d.items ?? []) as RegulatoryItemView[];
        setItems(list);
        if (list.length > 0) {
          setSelectedItem(list[0]!);
        } else {
          setSelectedItem(null);
        }
      });
  }, [orgId, refreshTick]);

  useEffect(() => {
    if (!selectedItem) {
      setPages([]);
      return;
    }
    fetch(`/api/documents/${encodeURIComponent(selectedItem.article_id)}/pages`)
      .then((r) => r.json())
      .then((d) => {
        const pg = (d.pages ?? []) as PageRow[];
        setPages(pg);
        const primarySec =
          selectedItem.relevantSections.find((s) => s.pageNumber === 22 || /14\.3/i.test(s.clause)) ??
          selectedItem.relevantSections[0];
        const relPage = primarySec?.pageNumber ?? pg[0]?.page_number ?? 1;
        setActivePageNum(relPage);
      });
  }, [selectedItem]);

  const currentPage = pages.find((p) => p.page_number === activePageNum) ?? pages[0] ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Regulatory Workspace</h1>
          <p className="page-subtitle">
            Document status verification (draft vs final), deterministic deadline basis, applicability, and page-level PDF evidence.
          </p>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card">No regulatory documents ingested yet for this profile.</div>
      ) : (
        <>
          {items.map((item) => (
            <section key={item.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                    <span className="badge badge-amber">{item.document_status}</span>
                    <span className="badge badge-slate">{item.document_type}</span>
                    {item.document_number && <span className="badge badge-blue mono">{item.document_number}</span>}
                    <span className="badge badge-amber">ILLUSTRATIVE DEMO DOCUMENT</span>
                  </div>
                  <h2 style={{ margin: 0, fontSize: 17 }}>{item.title}</h2>
                  <div style={{ fontSize: 12.5, color: "var(--ink-muted)", marginTop: 4 }}>
                    Authority: <strong>{item.issuing_authority}</strong> · Geography: {item.affected_geographies}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  {(() => {
                    const primarySec =
                      item.relevantSections.find((s) => s.pageNumber === 22 || /14\.3/i.test(s.clause)) ??
                      item.relevantSections[0];
                    const targetPage = primarySec?.pageNumber ?? 22;
                    return (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setSelectedItem(item);
                            setActivePageNum(targetPage);
                          }}
                        >
                          <FileSearch size={14} /> Jump to Page {targetPage}
                        </button>
                        <a
                          href={`/api/documents/${encodeURIComponent(item.article_id)}/pdf#page=${targetPage}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm"
                        >
                          <ExternalLink size={14} /> Open PDF (#page={targetPage})
                        </a>
                      </>
                    );
                  })()}
                </div>
              </div>

              <div className="grid-3">
                <div className="card-subtle">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-muted)" }}>PUBLICATION &amp; DEADLINE</span>
                    <span
                      className={`badge ${
                        item.deadline_confidence === "high"
                          ? "badge-green"
                          : item.deadline_confidence === "medium"
                            ? "badge-amber"
                            : "badge-red"
                      }`}
                    >
                      {item.deadline_confidence === "high"
                        ? "Confirmed Formula"
                        : item.deadline_confidence === "medium"
                          ? "Inferred Rule"
                          : "Uncertain / Verify"}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, marginTop: 6 }}>
                    Published: <strong className="mono">{item.publication_date ?? "Unknown"}</strong>
                  </div>
                  <div style={{ fontSize: 13, marginTop: 2 }}>
                    Comment Deadline:{" "}
                    <strong className="mono" style={{ color: "var(--accent)" }}>
                      {item.comment_deadline ?? "Deadline unclear — verify notice"}
                    </strong>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 4 }}>
                    Raw wording: &ldquo;{item.comment_deadline_raw ?? "None"}&rdquo;
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 4 }}>
                    Calculation: {item.comment_deadline_basis}
                  </div>
                </div>

                <div className="card-subtle">
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-muted)" }}>APPLICABILITY & EXEMPTIONS</div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>{item.applicability}</div>
                  <div style={{ fontSize: 12.5, color: "var(--ink-muted)", marginTop: 4 }}>
                    <strong>Products:</strong> {item.affected_products}
                  </div>
                  {item.exemptions && (
                    <div style={{ fontSize: 12.5, color: "var(--ink-muted)", marginTop: 4 }}>
                      <strong>Exemptions:</strong> {item.exemptions}
                    </div>
                  )}
                  {item.transition_period && (
                    <div style={{ fontSize: 12.5, color: "var(--ink-muted)", marginTop: 4 }}>
                      <strong>Transition:</strong> {item.transition_period}
                    </div>
                  )}
                </div>

                <div className="card-subtle">
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-muted)" }}>RELEVANT CLAUSES &amp; LIMITATIONS</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8, maxHeight: 136, overflowY: "auto", paddingRight: 2 }}>
                    {item.relevantSections.map((sec, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`btn btn-sm${activePageNum === sec.pageNumber ? " btn-primary" : ""}`}
                        onClick={() => {
                          setSelectedItem(item);
                          if (sec.pageNumber) setActivePageNum(sec.pageNumber);
                        }}
                      >
                        {sec.clause === `Page ${sec.pageNumber}`
                          ? `Page ${sec.pageNumber ?? "?"}: ${sec.sectionHeading}`
                          : `Page ${sec.pageNumber ?? "?"}: ${sec.clause}`}
                      </button>
                    ))}
                  </div>
                  {item.extraction_limitations && (
                    <div style={{ fontSize: 12, color: "var(--amber)", marginTop: 8 }}>
                      <strong>Note:</strong> {item.extraction_limitations}
                    </div>
                  )}
                  <div style={{ marginTop: 8 }}>
                    <Link href={`/stories/${item.story_id}`} style={{ fontSize: 12, color: "var(--accent)", fontWeight: 600 }}>
                      Open Story Timeline →
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          ))}

          {selectedItem && pages.length > 0 && (
            <section className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                <h2 className="section-title" style={{ margin: 0 }}>
                  Extracted PDF Page Viewer — {pages.length} pages
                </h2>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {[1, 2, 22, 23, 24]
                    .filter((n) => pages.some((p) => p.page_number === n))
                    .map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`btn btn-sm ${activePageNum === n ? "btn-primary" : ""}`}
                        onClick={() => setActivePageNum(n)}
                      >
                        Page {n}
                      </button>
                    ))}
                  <select
                    aria-label="Select PDF page"
                    className="select"
                    style={{ width: "auto", padding: "4px 8px", fontSize: 12.5 }}
                    value={activePageNum}
                    onChange={(e) => setActivePageNum(Number(e.target.value))}
                  >
                    {pages.map((p) => (
                      <option key={p.page_number} value={p.page_number}>
                        Page {p.page_number} {p.section_heading ? `— ${p.section_heading.slice(0, 36)}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {currentPage && (
                <div className="card-subtle">
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 12.5 }}>
                    <strong>
                      Page {currentPage.page_number}
                      {currentPage.section_heading ? ` · ${currentPage.section_heading}` : ""}
                    </strong>
                    <span className={`badge ${currentPage.is_ocr === 1 || currentPage.extraction_quality !== "high" ? "badge-amber" : "badge-green"}`}>
                      {currentPage.is_ocr === 1
                        ? "OCR-Derived (Verify Against PDF)"
                        : currentPage.extraction_quality === "low" || !currentPage.text_content
                          ? "Scanned / Empty Page — OCR Needed"
                          : `Extracted Text (${currentPage.extraction_quality})`}
                    </span>
                  </div>
                  {(currentPage.is_ocr === 1 || !currentPage.text_content) && (
                    <div className="alert-banner alert-amber" style={{ marginBottom: 8, boxShadow: "none" }}>
                      <span>
                        Scanned/OCR limitation: this page has no native text layer or relies on OCR; verify exact numbers in the original PDF.
                      </span>
                    </div>
                  )}
                  <pre
                    className="mono"
                    style={{
                      margin: 0,
                      whiteSpace: "pre-wrap",
                      fontSize: 12.5,
                      lineHeight: 1.6,
                      background: "var(--surface)",
                      padding: 14,
                      borderRadius: 8,
                      border: "1px solid var(--border)",
                    }}
                  >
                    {currentPage.text_content || "(No text extracted on this page)"}
                  </pre>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

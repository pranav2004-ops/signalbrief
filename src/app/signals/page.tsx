"use client";

import React, { useEffect, useState } from "react";
import { Upload, Link2, FilePlus2 } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";
import { formatIst } from "@/components/Badges";

interface ArticleView {
  id: string;
  source_id: string;
  source_name: string;
  source_type: string;
  canonical_url: string;
  title: string;
  body_text: string;
  original_language: string;
  translated_title: string | null;
  translated_summary: string | null;
  published_at: string | null;
  first_seen_at: string;
  fetched_at: string;
  extraction_status: string;
  extraction_quality: string;
  is_paywalled: number;
  is_demo_data: number;
}

export default function LiveSignalsPage() {
  const { orgId, refreshTick, triggerRefresh } = useSignalBrief();
  const [articles, setArticles] = useState<ArticleView[]>([]);
  const [mode, setMode] = useState<"url" | "text" | "pdf">("text");
  const [urlInput, setUrlInput] = useState("");
  const [titleInput, setTitleInput] = useState("");
  const [bodyInput, setBodyInput] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [ingestResult, setIngestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [showOriginalHindi, setShowOriginalHindi] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetch(`/api/stories?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => setArticles(d.articles ?? []));
  }, [orgId, refreshTick]);

  async function handleManualIngest(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setIngestResult(null);
    try {
      let res: Response;
      if (mode === "pdf") {
        if (!pdfFile) {
          setIngestResult({ ok: false, message: "Please select a PDF file." });
          return;
        }
        const fd = new FormData();
        fd.append("file", pdfFile);
        fd.append("organizationId", orgId);
        if (titleInput.trim()) fd.append("title", titleInput.trim());
        res = await fetch("/api/ingest/manual", { method: "POST", body: fd });
      } else {
        res = await fetch("/api/ingest/manual", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            organizationId: orgId,
            url: urlInput,
            title: titleInput,
            bodyText: bodyInput,
          }),
        });
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setIngestResult({ ok: false, message: data.error || "Ingestion failed" });
      } else {
        setIngestResult({
          ok: true,
          message: `Ingested (${data.status}) -> linked to story ${data.storyId}`,
        });
        setUrlInput("");
        setTitleInput("");
        setBodyInput("");
        setPdfFile(null);
        triggerRefresh();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Live Signals & Manual Ingestion</h1>
          <p className="page-subtitle">
            Raw incoming items before and after story deduplication, plus manual URL, pasted text, and PDF upload ingestion.
          </p>
        </div>
      </div>

      <section className="card">
        <h2 className="section-title">Manual Signal Ingestion (URL / Text / PDF Upload)</h2>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button type="button" className={`btn btn-sm ${mode === "text" ? "btn-primary" : ""}`} onClick={() => setMode("text")}>
            <FilePlus2 size={14} /> Paste Text
          </button>
          <button type="button" className={`btn btn-sm ${mode === "url" ? "btn-primary" : ""}`} onClick={() => setMode("url")}>
            <Link2 size={14} /> Public URL
          </button>
          <button type="button" className={`btn btn-sm ${mode === "pdf" ? "btn-primary" : ""}`} onClick={() => setMode("pdf")}>
            <Upload size={14} /> Upload PDF
          </button>
        </div>

        <form onSubmit={handleManualIngest} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {mode === "url" && (
            <input
              className="input"
              type="url"
              required
              placeholder="https://example.com/battery-news-or-rss-or-pdf"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
          )}
          {mode === "text" && (
            <>
              <input
                className="input"
                required
                placeholder="Headline / Title (e.g. Supplier correction notice)"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
              />
              <textarea
                className="textarea"
                rows={3}
                required
                placeholder="Paste article text, WhatsApp/email note, or Hindi/English bulletin..."
                value={bodyInput}
                onChange={(e) => setBodyInput(e.target.value)}
              />
            </>
          )}
          {mode === "pdf" && (
            <>
              <input
                className="input"
                placeholder="Optional document title override"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
              />
              <input
                className="input"
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
              />
            </>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
              {submitting ? "Ingesting..." : "Ingest & Analyse"}
            </button>
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              SSRF-guarded URLs, magic-byte PDF checks, and idempotent hashing enforced.
            </span>
          </div>
        </form>

        {ingestResult && (
          <div className={`alert-banner ${ingestResult.ok ? "alert-blue" : "alert-red"}`} style={{ marginTop: 12 }}>
            {ingestResult.message}
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="section-title">Ingested Source Documents ({articles.length})</h2>
        {articles.length === 0 ? (
          <p style={{ fontSize: 13, color: "var(--ink-muted)" }}>No documents ingested yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {articles.map((a) => {
              const isHindi = a.original_language === "hi" || a.original_language === "hi-en";
              const showOrig = showOriginalHindi[a.id] ?? false;
              return (
                <article key={a.id} className="card-subtle" style={{ minWidth: 0, overflow: "hidden" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                    <strong style={{ fontSize: 14 }}>
                      {isHindi && !showOrig && a.translated_title ? a.translated_title : a.title}
                    </strong>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <span className={`badge ${a.is_demo_data === 0 ? "badge-green" : "badge-amber"}`}>
                        {a.is_demo_data === 0 ? "Live Source" : "Synthetic Demo"}
                      </span>
                      <span className="badge badge-slate">{a.source_name}</span>
                      <span className="badge badge-blue">Lang: {a.original_language}</span>
                      <span className="badge badge-slate">Quality: {a.extraction_quality}</span>
                      {a.is_paywalled === 1 && <span className="badge badge-red">Paywalled</span>}
                    </div>
                  </div>
                  <p style={{ margin: "6px 0", fontSize: 13, color: "var(--ink-muted)" }}>
                    {isHindi && !showOrig && a.translated_summary
                      ? a.translated_summary
                      : a.body_text.slice(0, 260) + (a.body_text.length > 260 ? "..." : "")}
                  </p>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 12, color: "var(--ink-muted)", minWidth: 0 }}>
                    <div style={{ minWidth: 0, maxWidth: "100%", flex: "1 1 0%" }}>
                      <div>
                        Published: {a.published_at ? formatIst(a.published_at) : "Unknown"} · Ingested:{" "}
                        {formatIst(a.fetched_at || a.first_seen_at)}
                      </div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>
                        {a.is_demo_data === 0 && !a.canonical_url.includes("demo.signalbrief.local") ? (
                          <a
                            href={a.canonical_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: "var(--accent)", fontWeight: 600, textDecoration: "underline" }}
                          >
                            View Now ↗
                          </a>
                        ) : (
                          <span style={{ color: "var(--ink-muted)" }}>Illustrative fixture</span>
                        )}
                      </div>
                    </div>
                    {isHindi && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setShowOriginalHindi((prev) => ({ ...prev, [a.id]: !showOrig }))}
                      >
                        {showOrig ? "Show English Summary" : "Show Original Hindi Text"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

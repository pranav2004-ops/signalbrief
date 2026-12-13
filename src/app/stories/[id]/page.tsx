"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";
import { EvidenceBadge, formatIst } from "@/components/Badges";

interface StoryDetailPayload {
  story: {
    id: string;
    title: string;
    canonical_summary: string;
    category: string;
    status: string;
    relevance_score: number;
    relevance_explanation: string;
    evidence_label: string;
    evidence_explanation: string;
    recommended_action: string;
    safety_watch: number;
    first_seen_at: string;
    last_updated_at: string;
  };
  articles: Array<{
    id: string;
    title: string;
    body_text: string;
    source_name: string;
    authority_tier: string;
    relationship_type: string;
    canonical_url: string;
    original_language: string;
    translated_summary: string | null;
    published_at: string | null;
  }>;
  claims: Array<{
    id: string;
    claim_text: string;
    claim_status: string;
    applicability_text: string | null;
    supersedes_claim_id: string | null;
    created_at: string;
  }>;
  evidence: Array<{
    id: string;
    claim_id: string;
    article_id: string;
    article_title: string;
    source_name: string;
    quoted_text: string;
    page_number: number | null;
    section_heading: string | null;
    evidence_type: string;
    source_independence_group: string;
    upstream_origin: string | null;
    independence_confidence: string;
  }>;
  headlineMismatches: Array<{ articleId: string; title: string; reason: string }>;
  briefExplanation?: string;
  relevanceBreakdown: Record<string, number>;
  missingEvidence: string[];
  independenceGroupCount: number;
}

const FEEDBACK_OPTIONS = [
  { type: "important", label: "Important" },
  { type: "watch", label: "Watch" },
  { type: "already_known", label: "Already Known" },
  { type: "dismiss", label: "Dismiss" },
];

function stripBoilerplate(text: string): string {
  return text
    .replace(/\s*\(Illustrative Fictional Company\)/gi, "")
    .replace(/^[^"]+reports\s+"[^"]+"\.\s*/i, "")
    .replace(/Matched\s+[\s\S]*?signals\s*\([^)]*\)\s*within\s*[\s\S]*?\)\)\.?/gi, "")
    .replace(/This development is currently reported by[^.]*\./gi, "")
    .replace(/This story consolidates[^.]*\./gi, "")
    .replace(/Within [^,]+, this falls under[^.]*\./gi, "")
    .replace(/Current evidence confidence is assessed[^.]*\./gi, "")
    .replace(/Depending on how this evolves,[^.]*\./gi, "")
    .replace(/The recommended operational posture[^.]*\./gi, "")
    .replace(/\s*Review impact on procurement, compliance, and competitive positioning\.?$/i, "")
    .trim();
}

export default function StoryDetailPage() {
  const params = useParams<{ id: string }>();
  const { orgId, refreshTick, triggerRefresh } = useSignalBrief();
  const [detail, setDetail] = useState<StoryDetailPayload | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    fetch(`/api/stories/${encodeURIComponent(params.id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setDetail(d));
  }, [params?.id, refreshTick]);

  async function sendFeedback(feedbackType: string) {
    if (!detail) return;
    const res = await fetch(`/api/stories/${encodeURIComponent(detail.story.id)}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedbackType, organizationId: orgId }),
    });
    const data = await res.json();
    setFeedbackMsg(
      `${data.changesApplied?.join(" ") ?? "Feedback recorded."} Updated score: ${Math.round(data.newRelevanceScore ?? detail.story.relevance_score)}%.`,
    );
    triggerRefresh();
  }

  if (!detail) {
    return (
      <div className="card">
        <Link href="/stories" className="btn btn-sm">
          <ArrowLeft size={14} /> Back to Story Intelligence
        </Link>
        <p style={{ marginTop: 12 }}>Loading story briefing...</p>
      </div>
    );
  }

  const { story, articles, claims, evidence, missingEvidence, relevanceBreakdown } = detail;
  const pubDate = articles[0]?.published_at ?? story.last_updated_at;

  const cleanRel = stripBoilerplate(story.relevance_explanation ?? "");
  const shortWhyMatters =
    cleanRel ||
    `Relevant to ${story.category} operations, supply-chain planning, and competitive positioning.`;

  const titleLower = story.title.trim().toLowerCase();
  const rawCanon = stripBoilerplate(story.canonical_summary ?? "");
  const whatHappenedText =
    rawCanon && rawCanon.toLowerCase() !== titleLower
      ? rawCanon
      : stripBoilerplate(articles[0]?.body_text ?? "").slice(0, 480) || story.title;

  const keyFacts = claims
    .filter((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted")
    .map((c) => c.claim_text.trim())
    .filter((t) => t.length > 0 && t.toLowerCase() !== titleLower)
    .slice(0, 4);

  const relevancePct = Math.max(0, Math.min(100, Math.round(story.relevance_score)));
  const confidencePct =
    story.evidence_label === "High"
      ? 90
      : story.evidence_label === "Moderate"
        ? 65
        : story.evidence_label === "Low"
          ? 35
          : 20;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 1120 }}>
      {/* Top Executive Header (shown once, never repeated below) */}
      <header className="card" style={{ padding: "20px 24px" }}>
        <Link href="/stories" className="btn btn-sm" style={{ marginBottom: 12 }}>
          <ArrowLeft size={14} /> Story Intelligence
        </Link>

        <h1 className="page-title" style={{ fontSize: 22, lineHeight: 1.32, marginBottom: 10 }}>
          {story.title}
        </h1>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <span className="mono" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
            {formatIst(pubDate)}
          </span>
          <EvidenceBadge label={story.evidence_label} />
          <span className="badge badge-blue">{relevancePct}% Relevance</span>
        </div>

        <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: "var(--ink-soft)", maxWidth: "78ch" }}>
          {shortWhyMatters}
        </p>
      </header>

      {detail.headlineMismatches.map((m) => (
        <div key={m.articleId} className="alert-banner alert-amber">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={16} />
            <span>
              <strong>Headline / Body Mismatch:</strong> {m.reason}
            </span>
          </div>
        </div>
      ))}

      {feedbackMsg && (
        <div className="alert-banner alert-blue">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <CheckCircle2 size={16} />
            <span>{feedbackMsg}</span>
          </div>
        </div>
      )}

      {/* Two-Column Executive Layout */}
      <div className="overview-workspace">
        {/* Left Column: 3 Clear Sections */}
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {/* 1. What happened? */}
          <section className="card" style={{ padding: "20px 24px" }}>
            <h2 style={{ margin: "0 0 10px 0", fontSize: 18, fontWeight: 700, color: "var(--ink)" }}>
              1. What happened?
            </h2>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65, color: "var(--ink-soft)" }}>
              {whatHappenedText}
            </p>
            {keyFacts.length > 0 && (
              <ul style={{ margin: "12px 0 0 18px", padding: 0, fontSize: 13.5, lineHeight: 1.6, color: "var(--ink-soft)" }}>
                {keyFacts.map((fact, idx) => (
                  <li key={idx} style={{ marginBottom: 4 }}>
                    {fact}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 2. Why does it matter? */}
          <section className="card" style={{ padding: "20px 24px" }}>
            <h2 style={{ margin: "0 0 12px 0", fontSize: 18, fontWeight: 700, color: "var(--ink)" }}>
              2. Why does it matter?
            </h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5, lineHeight: 1.6 }}>
              <div>
                <strong>Business Impact:</strong>{" "}
                <span style={{ color: "var(--ink-soft)" }}>{shortWhyMatters}</span>
              </div>
              <div>
                <strong>Risks &amp; Opportunities:</strong>{" "}
                <span style={{ color: "var(--ink-soft)" }}>
                  {missingEvidence.length > 0
                    ? `Watch for verification gaps (${missingEvidence[0]}). Early awareness enables proactive supplier and compliance positioning.`
                    : `Track follow-up announcements for concrete pricing, capacity, or regulatory timelines.`}
                </span>
              </div>
              <div>
                <strong>Recommended Action:</strong>{" "}
                <span style={{ color: "var(--ink)", textTransform: "capitalize" }}>{story.recommended_action}</span>
              </div>
            </div>
          </section>

          {/* 3. Evidence and Sources */}
          <section className="card" style={{ padding: "20px 24px" }}>
            <h2 style={{ margin: "0 0 12px 0", fontSize: 18, fontWeight: 700, color: "var(--ink)" }}>
              3. Evidence and Sources
            </h2>
            <p style={{ margin: "0 0 12px 0", fontSize: 13.5, color: "var(--ink-soft)" }}>
              {story.evidence_explanation} ({detail.independenceGroupCount} independent source lineage
              {detail.independenceGroupCount === 1 ? "" : "s"}).
            </p>

            {evidence.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
                {evidence.slice(0, 4).map((ev) => (
                  <div key={ev.id} className="card-subtle" style={{ padding: "10px 12px", fontSize: 13 }}>
                    <div>&ldquo;{ev.quoted_text}&rdquo;</div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginTop: 4 }}>
                      {ev.source_name}
                      {ev.page_number ? ` · Page ${ev.page_number}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {articles.map((art) => (
                <a
                  key={art.id}
                  href={art.canonical_url}
                  target="_blank"
                  rel="noreferrer"
                  className="card-subtle"
                  style={{
                    padding: "10px 12px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    textDecoration: "none",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13, color: "var(--ink)" }}>{art.title}</div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginTop: 2 }}>
                      {art.source_name} · {art.published_at ? formatIst(art.published_at) : "Recent"}
                    </div>
                  </div>
                  <ExternalLink size={14} color="var(--accent)" style={{ flexShrink: 0 }} />
                </a>
              ))}
            </div>
          </section>
        </div>

        {/* Right Column: Visual Scores, Metrics & Actions */}
        <aside style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="card" style={{ padding: "18px 20px" }}>
            <h3 className="section-title" style={{ marginBottom: 14 }}>Signal Metrics</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>
                  <span>Business Relevance</span>
                  <span className="mono">{relevancePct}%</span>
                </div>
                <div style={{ height: 8, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                  <div style={{ width: `${relevancePct}%`, height: "100%", background: "var(--accent)", borderRadius: 999 }} />
                </div>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>
                  <span>Evidence Confidence</span>
                  <span className="mono">{confidencePct}%</span>
                </div>
                <div style={{ height: 8, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${confidencePct}%`,
                      height: "100%",
                      background: confidencePct >= 75 ? "#16a34a" : "#d97706",
                      borderRadius: 999,
                    }}
                  />
                </div>
              </div>

              {Object.entries(relevanceBreakdown).length > 0 && (
                <div style={{ paddingTop: 10, borderTop: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--ink-muted)" }}>
                    Score Factors
                  </div>
                  {Object.entries(relevanceBreakdown).map(([k, v]) => (
                    <div key={k}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
                        <span style={{ textTransform: "capitalize" }}>{k.replace(/_/g, " ")}</span>
                        <span className="mono" style={{ color: "var(--ink-muted)" }}>{Math.round(v)}%</span>
                      </div>
                      <div style={{ height: 5, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                        <div style={{ width: `${Math.min(100, v * 4)}%`, height: "100%", background: "#60a5fa", borderRadius: 999 }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="card" style={{ padding: "18px 20px" }}>
            <h3 className="section-title" style={{ marginBottom: 10 }}>Next Step &amp; Triage</h3>
            <p style={{ fontSize: 13, color: "var(--ink-soft)", margin: "0 0 12px 0" }}>
              Next action: <strong style={{ textTransform: "capitalize" }}>{story.recommended_action}</strong>
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {FEEDBACK_OPTIONS.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void sendFeedback(opt.type)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

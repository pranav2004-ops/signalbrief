"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, FileText, GitCommit } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";
import { ClaimStatusBadge, EvidenceBadge, StatusBadge, formatIst } from "@/components/Badges";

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
  corrections: Array<{
    id: string;
    correction_type: string;
    change_summary: string;
    old_value_json: string;
    new_value_json: string;
    detected_at: string;
  }>;
  events: Array<{
    id: string;
    event_type: string;
    title: string;
    description: string;
    occurred_at: string;
  }>;
  regulatoryItems: Array<{
    id: string;
    article_id: string;
    document_status: string;
    comment_deadline: string | null;
  }>;
  headlineMismatches: Array<{ articleId: string; title: string; reason: string }>;
  relevanceBreakdown: Record<string, number>;
  missingEvidence: string[];
  independenceGroupCount: number;
  independenceGroups: string[];
}

const FEEDBACK_OPTIONS = [
  { type: "important", label: "Important" },
  { type: "more_like_this", label: "More like this" },
  { type: "less_like_this", label: "Less like this" },
  { type: "already_known", label: "Already known" },
  { type: "watch", label: "Watch this" },
  { type: "dismiss", label: "Dismiss" },
  { type: "irrelevant", label: "Irrelevant" },
];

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
      `${data.changesApplied?.join(" ") ?? "Feedback recorded."} New relevance score: ${data.newRelevanceScore}/100.`,
    );
    triggerRefresh();
  }

  if (!detail) {
    return (
      <div className="card">
        <Link href="/stories" className="btn btn-sm"><ArrowLeft size={14} /> Back to Stories</Link>
        <p style={{ marginTop: 12 }}>Loading story details...</p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <Link href="/stories" className="btn btn-sm" style={{ marginBottom: 10 }}>
          <ArrowLeft size={14} /> Back to Story Intelligence
        </Link>
        <div className="page-header">
          <div>
            <h1 className="page-title">{detail.story.title}</h1>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              <EvidenceBadge label={detail.story.evidence_label} />
              <StatusBadge status={detail.story.status} safetyWatch={detail.story.safety_watch === 1} />
              <span className="badge badge-blue">Relevance: {detail.story.relevance_score}/100</span>
              <span className="badge badge-slate">
                {detail.articles.length} article(s) · {detail.independenceGroupCount} independent lineage(s)
              </span>
              <span className="badge badge-slate">Action: {detail.story.recommended_action}</span>
            </div>
          </div>
        </div>
      </div>

      {detail.headlineMismatches.map((m) => (
        <div key={m.articleId} className="alert-banner alert-amber">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={16} />
            <span>
              <strong>Headline / Body Mismatch Flagged:</strong> {m.reason} (Article: &ldquo;{m.title}&rdquo;)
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

      <div className="grid-2">
        <section className="card">
          <h2 className="section-title">Evidence Assessment & Source Independence</h2>
          <p style={{ fontSize: 13.5, marginTop: 0 }}>{detail.story.evidence_explanation}</p>
          <div style={{ fontSize: 12.5, color: "var(--ink-muted)", marginBottom: 10 }}>
            Independent Source Lineages: <strong>{detail.independenceGroupCount}</strong> (
            <span className="mono">{detail.independenceGroups.join(", ")}</span>)
          </div>
          {detail.missingEvidence.length > 0 && (
            <div className="card-subtle">
              <strong style={{ fontSize: 12.5 }}>Missing Evidence / Gaps:</strong>
              <ul style={{ margin: "6px 0 0 18px", fontSize: 12.5, color: "var(--ink-muted)" }}>
                {detail.missingEvidence.map((me, i) => (
                  <li key={i}>{me}</li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="section-title">Business Relevance Breakdown ({detail.story.relevance_score}/100)</h2>
          <p style={{ fontSize: 13, color: "var(--ink-muted)", marginTop: 0 }}>{detail.story.relevance_explanation}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {Object.entries(detail.relevanceBreakdown).map(([k, v]) => (
              <div key={k}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                  <span style={{ textTransform: "capitalize" }}>{k.replace(/_/g, " ")}</span>
                  <span className="mono">{v}</span>
                </div>
                <div style={{ height: 6, background: "var(--surface-subtle)", borderRadius: 999 }}>
                  <div style={{ width: `${Math.min(100, v * 4)}%`, height: "100%", background: "var(--accent)", borderRadius: 999 }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card">
        <h2 className="section-title">Claims & Exact Source Evidence (Current & Superseded)</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>Claim</th>
                <th>Applicability</th>
                <th>Supporting / Qualifying Excerpt</th>
              </tr>
            </thead>
            <tbody>
              {detail.claims.map((c) => {
                const evs = detail.evidence.filter((e) => e.claim_id === c.id);
                return (
                  <tr key={c.id} style={{ opacity: c.claim_status === "superseded" ? 0.72 : 1 }}>
                    <td>
                      <ClaimStatusBadge status={c.claim_status} />
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{c.claim_text}</div>
                      {c.supersedes_claim_id && (
                        <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                          Supersedes: {c.supersedes_claim_id}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>{c.applicability_text ?? "—"}</td>
                    <td>
                      {evs.map((e) => (
                        <div key={e.id} style={{ marginBottom: 6, fontSize: 12.5 }}>
                          <div>&ldquo;{e.quoted_text}&rdquo;</div>
                          <div style={{ color: "var(--ink-muted)", fontSize: 11.5 }}>
                            Source: <strong>{e.source_name}</strong> · Lineage:{" "}
                            <span className="mono">{e.source_independence_group}</span>
                            {e.page_number ? (
                              <>
                                {" "}
                                ·{" "}
                                <Link href="/regulations" style={{ color: "var(--accent)", fontWeight: 600 }}>
                                  Page {e.page_number} ({e.section_heading ?? "Jump"})
                                </Link>
                              </>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <h2 className="section-title">Story Evolution Timeline</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {detail.events.map((ev) => (
              <div key={ev.id} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <GitCommit size={16} color="var(--accent)" style={{ marginTop: 3, flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{ev.title}</div>
                  <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>{ev.description}</div>
                  <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>{formatIst(ev.occurred_at)}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <h2 className="section-title">Attached Source Articles ({detail.articles.length})</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {detail.articles.map((a) => (
              <div key={a.id} className="card-subtle">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>{a.title}</strong>
                  <span className="badge badge-slate">{a.relationship_type}</span>
                </div>
                <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 4 }}>
                  {a.source_name} ({a.authority_tier}) · {a.published_at ? formatIst(a.published_at) : "Date unknown"}
                </div>
                {a.translated_summary && (
                  <div style={{ fontSize: 12.5, marginTop: 6 }}>
                    <strong>English Summary:</strong> {a.translated_summary}
                  </div>
                )}
              </div>
            ))}
            {detail.regulatoryItems.length > 0 && (
              <Link href="/regulations" className="btn btn-primary btn-sm">
                <FileText size={14} /> Open Regulatory Clause & Page Viewer
              </Link>
            )}
          </div>
        </section>
      </div>

      <section className="card">
        <h2 className="section-title">Analyst Feedback &amp; Preference Learning</h2>
        <p style={{ fontSize: 12.5, color: "var(--ink-muted)", marginTop: 0 }}>
          Feedback updates topic priorities and preference weights transparently and persists to SQLite.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {FEEDBACK_OPTIONS.map((opt) => (
            <button key={opt.type} type="button" className="btn btn-sm" onClick={() => void sendFeedback(opt.type)}>
              {opt.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

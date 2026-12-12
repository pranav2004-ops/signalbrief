"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, FileText, GitCommit, ShieldCheck } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";
import { ActionBadge, ClaimStatusBadge, EvidenceBadge, StatusBadge, formatIst } from "@/components/Badges";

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
    urgency: string;
    safety_watch: number;
    is_demo_data: number;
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
    first_seen_at: string;
    fetched_at: string;
    is_demo_data: number;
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
    canonical_url: string;
    source_name: string;
    authority_tier: string;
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
  evidenceGradingReason?: string;
  decisionStructure?: {
    facts: string[];
    implications: string[];
    recommendation: string;
    assumptions: string[];
    unknowns: string[];
  };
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
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    fetch(`/api/stories/${encodeURIComponent(params.id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: StoryDetailPayload | null) => {
        setDetail(d);
        if (d?.claims && d.claims.length > 0) {
          const active = d.claims.find((c) => c.claim_status !== "superseded" && c.claim_status !== "retracted");
          setSelectedClaimId((prev) => (prev && d.claims.some((c) => c.id === prev) ? prev : (active ?? d.claims[0]!).id));
        }
      });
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

  const selectedClaim = detail.claims.find((c) => c.id === selectedClaimId) ?? detail.claims[0] ?? null;
  const selectedClaimEvidence = selectedClaim
    ? detail.evidence.filter((e) => e.claim_id === selectedClaim.id)
    : [];
  const lowConfidence = detail.story.evidence_label === "Low" || detail.story.evidence_label === "Unverified";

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
              <span className="badge badge-slate">Urgency: {detail.story.urgency.toUpperCase()}</span>
              <span className="badge badge-slate">
                {detail.articles.length} article(s) · {detail.independenceGroupCount} independent lineage(s)
              </span>
              <ActionBadge action={detail.story.recommended_action} />
              <span className={`badge ${detail.story.is_demo_data === 0 ? "badge-green" : "badge-amber"}`}>
                {detail.story.is_demo_data === 0 ? "LIVE PUBLIC SOURCE" : "ILLUSTRATIVE DEMO"}
              </span>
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
          <h2 className="section-title">Evidence Assessment &amp; Source Independence</h2>
          <p style={{ fontSize: 13.5, marginTop: 0 }}>{detail.story.evidence_explanation}</p>
          {detail.evidenceGradingReason && (
            <div className="card-subtle" style={{ marginBottom: 10, fontSize: 12.5 }}>
              <strong>Why {detail.story.evidence_label}:</strong> {detail.evidenceGradingReason}
            </div>
          )}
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

      {detail.decisionStructure && (
        <section className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <h2 className="section-title" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <ShieldCheck size={17} color="var(--accent)" />
              Structured Business Recommendation
            </h2>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <span className="badge badge-slate">Urgency: {detail.story.urgency.toUpperCase()}</span>
              <EvidenceBadge label={detail.story.evidence_label} />
              <ActionBadge action={detail.decisionStructure.recommendation} />
            </div>
          </div>
          {lowConfidence && (
            <div className="alert-banner alert-amber" style={{ marginBottom: 12, boxShadow: "none" }}>
              <span>
                <strong>Confidence Safeguard ({detail.story.evidence_label} Evidence):</strong> SignalBrief does{" "}
                <em>not</em> issue definitive commercial decisions on low-confidence or unverified claims—recommended step is
                strictly controlled verification or monitoring.
              </span>
            </div>
          )}
          <div className="grid-2">
            <div className="card-subtle">
              <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-muted)" }}>VERIFIED FACTS</div>
              <ul style={{ margin: "6px 0 0 18px", fontSize: 13 }}>
                {detail.decisionStructure.facts.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </div>
            <div className="card-subtle">
              <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-muted)" }}>IMPLICATIONS</div>
              <ul style={{ margin: "6px 0 0 18px", fontSize: 13 }}>
                {detail.decisionStructure.implications.length > 0 ? (
                  detail.decisionStructure.implications.map((imp, i) => <li key={i}>{imp}</li>)
                ) : (
                  <li>No immediate operational shift required unless primary evidence changes.</li>
                )}
              </ul>
            </div>
            <div className="card-subtle">
              <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-muted)" }}>ASSUMPTIONS</div>
              <ul style={{ margin: "6px 0 0 18px", fontSize: 13 }}>
                {detail.decisionStructure.assumptions.length > 0 ? (
                  detail.decisionStructure.assumptions.map((a, i) => <li key={i}>{a}</li>)
                ) : (
                  <li>Evaluated strictly against the active company profile weights and product scope.</li>
                )}
              </ul>
            </div>
            <div className="card-subtle">
              <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-muted)" }}>UNKNOWNS &amp; VERIFICATION GAPS</div>
              <ul style={{ margin: "6px 0 0 18px", fontSize: 13 }}>
                {(detail.decisionStructure.unknowns.length > 0 ? detail.decisionStructure.unknowns : detail.missingEvidence).map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
                {detail.decisionStructure.unknowns.length === 0 && detail.missingEvidence.length === 0 && (
                  <li>No open evidence gaps logged.</li>
                )}
              </ul>
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <h2 className="section-title" style={{ margin: 0 }}>Claims &amp; Exact Source Evidence (Click a Claim to Inspect Provenance)</h2>
          <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{detail.claims.length} claim(s) logged</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>Claim (Click to Inspect)</th>
                <th>Applicability</th>
                <th>Supporting / Qualifying Excerpt</th>
              </tr>
            </thead>
            <tbody>
              {detail.claims.map((c) => {
                const evs = detail.evidence.filter((e) => e.claim_id === c.id);
                const isSelected = selectedClaim?.id === c.id;
                return (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedClaimId(c.id)}
                    style={{
                      cursor: "pointer",
                      opacity: c.claim_status === "superseded" ? 0.78 : 1,
                      background: isSelected ? "#eff6ff" : undefined,
                    }}
                  >
                    <td>
                      <ClaimStatusBadge status={c.claim_status} />
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: isSelected ? "var(--accent-strong)" : undefined }}>{c.claim_text}</div>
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

        {selectedClaim && (
          <div className="card-subtle" style={{ marginTop: 14, borderColor: "#bfdbfe" }}>
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>Selected Claim Provenance: {selectedClaim.claim_text}</strong>
              <ClaimStatusBadge status={selectedClaim.claim_status} />
            </div>
            {selectedClaimEvidence.length === 0 ? (
              <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>No supporting excerpts attached to this claim.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {selectedClaimEvidence.map((e) => (
                  <div key={e.id} style={{ fontSize: 12.5, background: "#ffffff", padding: 10, borderRadius: 8, border: "1px solid var(--border)" }}>
                    <div>&ldquo;{e.quoted_text}&rdquo;</div>
                    <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 8, fontSize: 11.5, color: "var(--ink-muted)" }}>
                      <span>Source: <strong>{e.source_name}</strong> ({e.authority_tier})</span>
                      <span>Lineage: <span className="mono">{e.source_independence_group}</span></span>
                      {e.upstream_origin && <span>Upstream Origin: {e.upstream_origin}</span>}
                      {e.canonical_url && !e.canonical_url.includes("demo.signalbrief.local") ? (
                        <a
                          href={e.canonical_url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: "var(--accent)", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}
                        >
                          <ExternalLink size={11} /> Original URL
                        </a>
                      ) : (
                        <span className="mono">URL: {e.canonical_url} (synthetic fixture)</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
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
                  {a.source_name} ({a.authority_tier}) · Published:{" "}
                  {a.published_at ? formatIst(a.published_at) : "Date unknown"} · Ingested:{" "}
                  {formatIst(a.fetched_at || a.first_seen_at)}
                </div>
                <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 4 }}>
                  {a.is_demo_data === 0 && !a.canonical_url.includes("demo.signalbrief.local") ? (
                    <a href={a.canonical_url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)", textDecoration: "underline" }}>
                      {a.canonical_url}
                    </a>
                  ) : (
                    <span>{a.canonical_url} (synthetic demo fixture)</span>
                  )}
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
                <FileText size={14} /> Open Regulatory Clause &amp; Page Viewer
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

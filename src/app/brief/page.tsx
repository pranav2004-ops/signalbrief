"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Download, ExternalLink, Send, X } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";
import { ActionBadge, EvidenceBadge, formatIst } from "@/components/Badges";

interface BriefingItem {
  storyId: string;
  title: string;
  development: string;
  whyItMatters: string;
  whatChanged: string;
  whyItMadeBrief: string;
  evidenceLabel: string;
  evidenceExplanation: string;
  relevanceScore: number;
  recommendedAction: string;
  sourceCount: number;
  independentSourceCount: number;
  sourceLinks: Array<{ title: string; url: string; sourceName: string }>;
  safetyWatch: boolean;
  hasCorrection: boolean;
  whatWouldChangeThis?: string | null;
  exposureInRupees?: string | null;
}

interface BriefingRecordView {
  id: string;
  version: number;
  generated_at: string;
  status: string;
  amendment_note: string | null;
  hindiDigest?: string;
  content: {
    organizationName: string;
    isIllustrativeDemo: boolean;
    whatChangedSinceYesterday: string;
    actNow: BriefingItem[];
    importantDevelopments: BriefingItem[];
    regulatoryWatch: BriefingItem[];
    emergingSignals: BriefingItem[];
    correctionsSinceLastBrief: Array<{
      storyId: string;
      storyTitle: string;
      oldClaim: string;
      newClaim: string;
      changeSummary: string;
      correctingSourceUrl: string;
      detectedAt: string;
    }>;
    lowConfidenceWatchlist: BriefingItem[];
    monitoringGaps: Array<{
      sourceId: string;
      sourceName: string;
      lastError: string;
      consecutiveFailures: number;
    }>;
    droppedCounts?: {
      totalDropped: number;
      duplicates: number;
      hype: number;
      rumours: number;
      mutedOrLow: number;
    };
    droppedItems?: Array<{
      title: string;
      reason: string;
      bucket: string;
    }>;
    openLoops?: Array<{
      storyId: string;
      conditionText: string;
      draftQuestion: string | null;
      status: string;
    }>;
  };
}

function BriefingSection({ title, items }: { title: string; items: BriefingItem[] }) {
  if (items.length === 0) return null;
  return (
    <section className="card">
      <h2 className="section-title">{title}</h2>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {items.map((item) => (
          <article key={item.storyId} className="card-subtle">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div>
                <Link href={`/stories/${item.storyId}`} style={{ fontSize: 15, fontWeight: 700, color: "var(--accent)" }}>
                  {item.title}
                </Link>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                  <EvidenceBadge label={item.evidenceLabel} />
                  {item.safetyWatch && <span className="badge badge-red">Safety Watch</span>}
                  {item.hasCorrection && <span className="badge badge-amber">Corrected</span>}
                  <span className="badge badge-blue">Relevance: {item.relevanceScore}/100</span>
                  <span className="badge badge-slate">
                    {item.sourceCount} source(s) · {item.independentSourceCount} independent lineage
                  </span>
                  {item.exposureInRupees && (
                    <span className="badge badge-amber" title="Illustrative rupee exposure">
                      {item.exposureInRupees}
                    </span>
                  )}
                </div>
              </div>
              <ActionBadge action={item.recommendedAction} />
            </div>

            <div style={{ marginTop: 10, fontSize: 13.5, display: "flex", flexDirection: "column", gap: 6 }}>
              <div>
                <strong>Development:</strong> {item.development}
              </div>
              <div>
                <strong>Why it matters:</strong> {item.whyItMatters}
              </div>
              <div style={{ color: "var(--ink-muted)", fontSize: 12.5 }}>
                <strong>What changed:</strong> {item.whatChanged} · <strong>Why it made the brief:</strong> {item.whyItMadeBrief}
              </div>
              <div style={{ color: "var(--ink-muted)", fontSize: 12.5 }}>
                <strong>Evidence assessment:</strong> {item.evidenceExplanation}
              </div>
              {item.whatWouldChangeThis && (
                <div style={{ color: "var(--accent)", fontSize: 12.5 }}>
                  <strong>What would change this:</strong> {item.whatWouldChangeThis}
                </div>
              )}
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 10, fontSize: 12 }}>
              <Link href={`/stories/${item.storyId}`} className="btn btn-sm">
                Inspect Evidence & Timeline
              </Link>
              {item.sourceLinks.map((src, i) => (
                <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--ink-muted)" }}>
                  <ExternalLink size={12} /> {src.sourceName}
                </span>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function MorningBriefPage() {
  const { orgId, refreshTick, loadDemo, simulateCorrection } = useSignalBrief();
  const [briefings, setBriefings] = useState<BriefingRecordView[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [briefLanguage, setBriefLanguage] = useState<"en" | "hi">("en");
  const [showDropped, setShowDropped] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [recipient, setRecipient] = useState("CEO & Leadership Team");
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [pendingDraftId, setPendingDraftId] = useState<string | null>(null);
  const [forwardedAlerts, setForwardedAlerts] = useState<
    Array<{
      id: string;
      story_id: string | null;
      recipient: string;
      subject: string;
      body: string;
      draftFollowUpNote?: string;
      created_at: string;
    }>
  >([]);
  const [evidenceAlerts, setEvidenceAlerts] = useState<
    Array<{ id: string; story_id: string | null; subject: string; body: string }>
  >([]);

  useEffect(() => {
    Promise.all([
      fetch(`/api/briefings?orgId=${encodeURIComponent(orgId)}`).then((r) => r.json()),
      fetch(`/api/outbox?orgId=${encodeURIComponent(orgId)}`).then((r) => r.json()),
    ]).then(([d, outboxData]) => {
      const list = (d.briefings ?? []) as BriefingRecordView[];
      setBriefings(list);
      if (list.length > 0) {
        const current = list.find((b) => b.status === "current") ?? list[0]!;
        setSelectedId(current.id);
      } else {
        setSelectedId("");
      }
      const items = (outboxData.items ?? []) as Array<{
        id: string;
        story_id: string | null;
        channel: string;
        recipient: string;
        subject: string;
        body: string;
        approval_metadata_json?: string;
        created_at: string;
      }>;
      setForwardedAlerts(
        items
          .filter((row) => row.channel === "forwarded_correction_alert")
          .map((row) => {
            let draftFollowUpNote: string | undefined;
            try {
              const meta = JSON.parse(row.approval_metadata_json ?? "{}") as { draftFollowUpNote?: string };
              draftFollowUpNote = meta.draftFollowUpNote;
            } catch {
              draftFollowUpNote = undefined;
            }
            return { ...row, draftFollowUpNote };
          }),
      );
      setEvidenceAlerts(items.filter((row) => row.channel === "evidence_transition_alert"));
    });
  }, [orgId, refreshTick]);

  async function queueFollowUpDraft(alert: {
    story_id: string | null;
    recipient: string;
    subject: string;
    draftFollowUpNote?: string;
  }) {
    if (!alert.draftFollowUpNote) return;
    const res = await fetch("/api/outbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_draft",
        organizationId: orgId,
        storyId: alert.story_id ?? undefined,
        channel: "email_ceo_digest",
        recipient: alert.recipient,
        subject: `Correction Follow-Up: ${alert.subject}`,
        messageBody: alert.draftFollowUpNote,
      }),
    });
    const data = await res.json();
    setPendingDraftId(data.id ?? null);
    setShareStatus(`CEO correction follow-up draft queued for explicit approval (id: ${data.id}).`);
  }

  const active =
    briefings.find((b) => b.id === selectedId) ??
    briefings.find((b) => b.status === "current") ??
    briefings[0] ??
    null;

  async function submitShareDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!active) return;
    const res = await fetch("/api/outbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_draft",
        organizationId: orgId,
        briefingId: active.id,
        channel: "email_ceo_digest",
        recipient,
        subject: `SignalBrief Morning Brief v${active.version}`,
        messageBody: active.content.whatChangedSinceYesterday,
      }),
    });
    const data = await res.json();
    setPendingDraftId(data.id ?? null);
    setShareStatus(
      `Draft queued for explicit human approval (id: ${data.id}). Approve below or in Settings -> Outbox before anything is marked sent.`,
    );
    setShareOpen(false);
  }

  async function resolveInlineDraft(decision: "approve" | "reject") {
    if (!pendingDraftId) return;
    await fetch("/api/outbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: decision, outboxId: pendingDraftId }),
    });
    setShareStatus(
      decision === "approve"
        ? `Draft ${pendingDraftId} approved and recorded in Notification Outbox (simulated local send).`
        : `Draft ${pendingDraftId} rejected and cancelled cleanly.`,
    );
    setPendingDraftId(null);
  }

  function exportMarkdownBrief() {
    if (!active) return;
    const sections: Array<[string, BriefingItem[]]> = [
      ["Act Now", active.content.actNow],
      ["Important Developments", active.content.importantDevelopments],
      ["Regulatory Watch", active.content.regulatoryWatch],
      ["Emerging Signals", active.content.emergingSignals],
      ["Low-Confidence Watchlist", active.content.lowConfidenceWatchlist],
    ];
    const lines = [
      `# SignalBrief Morning Brief — Version ${active.version} (${active.status})`,
      `**Organization:** ${active.content.organizationName} | **Generated:** ${formatIst(active.generated_at)}`,
      "",
      `## What Changed`,
      active.content.whatChangedSinceYesterday,
      "",
    ];
    for (const [label, items] of sections) {
      if (items.length === 0) continue;
      lines.push(`## ${label}`);
      for (const item of items) {
        lines.push(`- **${item.title}** (Relevance: ${item.relevanceScore}/100 | Evidence: ${item.evidenceLabel} | ${item.independentSourceCount} independent lineage)`);
        lines.push(`  - Development: ${item.development}`);
        lines.push(`  - Why it matters: ${item.whyItMatters}`);
      }
      lines.push("");
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `signalbrief-morning-brief-v${active.version}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Morning Brief</h1>
          <p className="page-subtitle">
            Company-aware daily intelligence separating confirmed regulations, reported claims, corrections, unverified signals, and monitoring gaps.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {briefings.length > 1 && (
            <select
              aria-label="Briefing version"
              className="select"
              style={{ width: "auto" }}
              value={active?.id ?? ""}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {briefings.map((b) => (
                <option key={b.id} value={b.id}>
                  Version {b.version} ({b.status}) — {formatIst(b.generated_at)}
                </option>
              ))}
            </select>
          )}
          {active && (
            <>
              <div style={{ display: "inline-flex", border: "1px solid var(--border-strong)", borderRadius: 8, overflow: "hidden" }}>
                <button
                  type="button"
                  className={`btn btn-sm${briefLanguage === "en" ? " btn-primary" : ""}`}
                  style={{ border: "none", borderRadius: 0 }}
                  onClick={() => setBriefLanguage("en")}
                >
                  English
                </button>
                <button
                  type="button"
                  className={`btn btn-sm${briefLanguage === "hi" ? " btn-primary" : ""}`}
                  style={{ border: "none", borderRadius: 0 }}
                  onClick={() => setBriefLanguage("hi")}
                >
                  हिन्दी (Hindi)
                </button>
              </div>
              <button type="button" className="btn btn-sm" onClick={exportMarkdownBrief}>
                <Download size={14} /> Export .md
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setShareOpen((v) => !v)}>
                <Send size={14} /> Draft CEO Share (Approval Required)
              </button>
            </>
          )}
        </div>
      </div>

      {shareStatus && (
        <div className="alert-banner alert-blue">
          <span>{shareStatus}</span>
          {pendingDraftId && (
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void resolveInlineDraft("approve")}>
                <Check size={13} /> Approve
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void resolveInlineDraft("reject")}>
                <X size={13} /> Reject
              </button>
            </div>
          )}
        </div>
      )}

      {shareOpen && active && (
        <form onSubmit={submitShareDraft} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h3 className="section-title" style={{ margin: 0 }}>Review Draft Before Approval</h3>
          <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink-muted)" }}>
            SignalBrief never sends external messages automatically. Submitting creates a pending-approval draft for review.
          </p>
          <input className="input" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="Recipient" />
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" className="btn btn-primary btn-sm">Queue for Approval</button>
            <button type="button" className="btn btn-sm" onClick={() => setShareOpen(false)}>Cancel</button>
          </div>
        </form>
      )}

      {forwardedAlerts.map((alert) => (
        <div key={alert.id} className="alert-banner alert-red" data-testid="forwarded-correction-alert">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>{alert.subject}</strong>
              <div style={{ fontSize: 13, marginTop: 2, whiteSpace: "pre-line" }}>{alert.body}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {alert.draftFollowUpNote && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void queueFollowUpDraft(alert)}>
                <Send size={13} /> Queue Follow-Up Note
              </button>
            )}
            {alert.story_id && (
              <Link href={`/stories/${alert.story_id}`} className="btn btn-sm">
                Inspect Corrected Story
              </Link>
            )}
          </div>
        </div>
      ))}

      {evidenceAlerts.map((ev) => (
        <div key={ev.id} className="alert-banner alert-blue" data-testid="evidence-transition-alert">
          <div>
            <strong>{ev.subject}</strong>
            <div style={{ fontSize: 13, marginTop: 2 }}>{ev.body}</div>
          </div>
          {ev.story_id && (
            <Link href={`/stories/${ev.story_id}`} className="btn btn-sm">
              Inspect Updated Evidence
            </Link>
          )}
        </div>
      ))}

      {!active ? (
        <div className="card">
          <h2 className="section-title">No Briefing Generated Yet</h2>
          <p style={{ fontSize: 13.5, color: "var(--ink-muted)" }}>
            Load the demo workspace or ingest sources to generate your first morning briefing.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => void loadDemo(false)}>
            Load Demo Workspace
          </button>
        </div>
      ) : (
        <>
          {active.amendment_note && (
            <div className="alert-banner alert-amber">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <AlertTriangle size={16} />
                <span>
                  <strong>{active.status === "amended" ? "Correction received after this briefing:" : "Briefing Notice:"}</strong>{" "}
                  {active.amendment_note}
                </span>
              </div>
              {briefings[0] && briefings[0].id !== active.id && (
                <button type="button" className="btn btn-sm" onClick={() => setSelectedId(briefings[0]!.id)}>
                  Jump to Latest (v{briefings[0].version})
                </button>
              )}
            </div>
          )}

          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div style={{ fontSize: 12, color: "var(--ink-muted)", fontWeight: 600 }}>
                  WHAT CHANGED SINCE YESTERDAY · VERSION {active.version} ({active.status.toUpperCase()})
                </div>
                <p style={{ margin: "6px 0 0 0", fontSize: 14.5, fontWeight: 500 }}>
                  {active.content.whatChangedSinceYesterday}
                </p>
              </div>
              {active.content.correctionsSinceLastBrief.length === 0 && (
                <button type="button" className="btn btn-amber btn-sm" onClick={() => void simulateCorrection()}>
                  Simulate 6 PM Correction
                </button>
              )}
            </div>
          </div>

          {active.content.correctionsSinceLastBrief.length > 0 && (
            <section className="card" style={{ borderColor: "#f59e0b" }}>
              <h2 className="section-title">Corrections Since Last Brief (Side-by-Side)</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {active.content.correctionsSinceLastBrief.map((c, idx) => (
                  <div key={idx} className="grid-2">
                    <div className="card-subtle" style={{ borderColor: "#fca5a5", background: "#fef2f2" }}>
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--red)" }}>PREVIOUS CLAIM (SUPERSEDED)</div>
                      <p style={{ margin: "6px 0 0 0", fontSize: 13 }}>{c.oldClaim}</p>
                    </div>
                    <div className="card-subtle" style={{ borderColor: "#86efac", background: "#f0fdf4" }}>
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--green)" }}>REVISED CURRENT CLAIM</div>
                      <p style={{ margin: "6px 0 0 0", fontSize: 13 }}>{c.newClaim}</p>
                      <div style={{ marginTop: 8 }}>
                        <Link href={`/stories/${c.storyId}`} className="btn btn-sm">
                          Inspect Voltara Evolution
                        </Link>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <BriefingSection title="Act Now" items={active.content.actNow} />
          <BriefingSection title="Important Developments" items={active.content.importantDevelopments} />
          <BriefingSection title="Regulatory Watch" items={active.content.regulatoryWatch} />
          <BriefingSection title="Emerging Signals" items={active.content.emergingSignals} />
          <BriefingSection title="Low-Confidence Watchlist" items={active.content.lowConfidenceWatchlist} />

          {briefLanguage === "hi" && active.hindiDigest && (
            <section className="card" style={{ borderColor: "#2563eb" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <h2 className="section-title" style={{ margin: 0 }}>
                  हिन्दी मॉर्निंग ब्रीफ (Scannable Hindi Digest · v{active.version})
                </h2>
                <button type="button" className="btn btn-sm" onClick={() => setBriefLanguage("en")}>
                  Back to English
                </button>
              </div>
              <pre
                style={{
                  margin: 0,
                  whiteSpace: "pre-wrap",
                  fontFamily: "inherit",
                  fontSize: 13.5,
                  lineHeight: 1.65,
                  background: "var(--surface-subtle)",
                  padding: 14,
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                }}
              >
                {active.hindiDigest}
              </pre>
            </section>
          )}

          {active.content.openLoops && active.content.openLoops.length > 0 && (
            <section className="card">
              <h2 className="section-title">Open Loops (Unverified Items to Resolve)</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {active.content.openLoops.map((loop, idx) => (
                  <div key={`${loop.storyId}-${idx}`} className="card-subtle">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13 }}>{loop.conditionText}</strong>
                      <span className="badge badge-amber">{loop.status}</span>
                    </div>
                    {loop.draftQuestion && (
                      <div style={{ fontSize: 12.5, color: "var(--ink-muted)", marginTop: 4 }}>
                        <strong>Suggested follow-up:</strong> {loop.draftQuestion}
                      </div>
                    )}
                    <div style={{ marginTop: 6 }}>
                      <Link href={`/stories/${loop.storyId}`} className="btn btn-sm">
                        Inspect Story
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {active.content.droppedItems && active.content.droppedItems.length > 0 && (
            <section className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div>
                  <h2 className="section-title" style={{ margin: 0 }}>
                    What I Dropped ({active.content.droppedCounts?.totalDropped ?? active.content.droppedItems.length} filtered out)
                  </h2>
                  {active.content.droppedCounts && (
                    <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 4 }}>
                      Duplicates collapsed: {active.content.droppedCounts.duplicates} · Unverified hype/PR:{" "}
                      {active.content.droppedCounts.hype} · Rumours: {active.content.droppedCounts.rumours} · Muted/Low:{" "}
                      {active.content.droppedCounts.mutedOrLow}
                    </div>
                  )}
                </div>
                <button type="button" className="btn btn-sm" onClick={() => setShowDropped((v) => !v)}>
                  {showDropped ? "Hide Details" : "Inspect Dropped Items"}
                </button>
              </div>
              {showDropped && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
                  {active.content.droppedItems.map((d, idx) => (
                    <div key={idx} className="card-subtle" style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <strong style={{ fontSize: 13 }}>{d.title}</strong>
                        <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>{d.reason}</div>
                      </div>
                      <span className="badge badge-slate">{d.bucket.toUpperCase()}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="card">
            <h2 className="section-title">Monitoring Gaps & Source Failures</h2>
            {active.content.monitoringGaps.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--ink-muted)" }}>No monitoring gaps recorded.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {active.content.monitoringGaps.map((g) => (
                  <div key={g.sourceId} className="alert-banner alert-red" style={{ padding: "8px 12px" }}>
                    <span>
                      <strong>{g.sourceName}:</strong> {g.lastError} ({g.consecutiveFailures} consecutive failure(s))
                    </span>
                    <Link href="/sources" className="btn btn-sm">Source Monitor</Link>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

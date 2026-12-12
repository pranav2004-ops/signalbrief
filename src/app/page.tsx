"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Layers,
  Scale,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";
import { ActionBadge, EvidenceBadge, StatusBadge, formatIst } from "@/components/Badges";

interface DashboardPayload {
  counts: {
    articles: number;
    stories: number;
    highPriority: number;
    corrections: number;
    regulatoryItems: number;
    sourcesTotal: number;
    sourcesHealthy: number;
    sourcesFailing: number;
    watchlist: number;
  };
  priorityStories: Array<{
    id: string;
    title: string;
    canonical_summary: string;
    category: string;
    status: string;
    relevance_score: number;
    evidence_label: string;
    recommended_action: string;
    safety_watch: number;
    last_updated_at: string;
  }>;
  corrections: Array<{
    id: string;
    story_id: string;
    story_title: string;
    change_summary: string;
    detected_at: string;
  }>;
  regulatoryItems: Array<{
    id: string;
    story_id: string;
    title: string;
    document_status: string;
    comment_deadline: string | null;
    comment_deadline_raw: string | null;
  }>;
  recentEvents: Array<{
    id: string;
    story_id: string;
    story_title: string;
    event_type: string;
    title: string;
    description: string;
    occurred_at: string;
  }>;
  topicDistribution: Array<{ category: string; count: number }>;
  lastRun: {
    id: string;
    status: string;
    finished_at: string | null;
    sources_checked: number;
    sources_failed: number;
    articles_ingested: number;
  } | null;
}

export default function OverviewPage() {
  const { orgId, refreshTick, loadDemo, loadingDemo } = useSignalBrief();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/dashboard?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (active) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Failed to load dashboard");
      });
    return () => {
      active = false;
    };
  }, [orgId, refreshTick]);

  if (error) {
    return <div className="alert-banner alert-red">Error loading dashboard: {error}</div>;
  }

  if (!data) {
    return <div className="card">Loading intelligence overview...</div>;
  }

  const maxTopicCount = Math.max(1, ...data.topicDistribution.map((t) => t.count));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Intelligence Overview</h1>
          <p className="page-subtitle">
            Real-time synthesis of monitored sources, story clusters, evidence grades, corrections, and monitoring gaps.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link href="/brief" className="btn btn-primary btn-sm">
            Open Morning Brief <ArrowRight size={14} />
          </Link>
          <Link href="/ask" className="btn btn-sm">
            <Sparkles size={14} /> Ask SignalBrief
          </Link>
        </div>
      </div>

      {data.counts.stories === 0 ? (
        <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <h2 className="section-title">Workspace Ready — No Stories Ingested Yet</h2>
            <p style={{ margin: 0, fontSize: 13.5, color: "var(--ink-muted)" }}>
              Click <strong>Load Demo Workspace</strong> in the top bar to ingest the Tuesday EV battery demo dataset
              (Voltara pricing, AIS-156 Page 22 draft PDF, Kestrel claim, Hindi lithium report, thermal thread) across 50 configured sources.
            </p>
          </div>
          <button type="button" className="btn btn-primary" disabled={loadingDemo} onClick={() => void loadDemo(false)}>
            Load Demo Workspace
          </button>
        </div>
      ) : null}

      <div className="grid-4">
        <div className="kpi-card kpi-blue">
          <div className="kpi-head">
            <span className="kpi-label">Volume Reduction</span>
            <span className="icon-well" style={{ background: "#eff6ff", color: "#2563eb" }}>
              <Layers size={15} />
            </span>
          </div>
          <div className="kpi-value">
            {data.counts.articles} <span style={{ fontSize: 14, color: "var(--ink-muted)", fontWeight: 500 }}>docs →</span>{" "}
            {data.counts.stories} <span style={{ fontSize: 14, color: "var(--ink-muted)", fontWeight: 500 }}>stories</span>
          </div>
          <div className="kpi-foot">{data.counts.highPriority} high-priority / safety signals</div>
        </div>

        <div className="kpi-card kpi-amber">
          <div className="kpi-head">
            <span className="kpi-label">Corrections Tracked</span>
            <span className="icon-well" style={{ background: "#fffbeb", color: "#d97706" }}>
              <ShieldAlert size={15} />
            </span>
          </div>
          <div className="kpi-value">{data.counts.corrections}</div>
          <div className="kpi-foot">
            {data.counts.corrections > 0 ? "Prior claims & briefings preserved" : "Click Simulate 6 PM Correction to test"}
          </div>
        </div>

        <div className="kpi-card kpi-emerald">
          <div className="kpi-head">
            <span className="kpi-label">Regulatory Watch</span>
            <span className="icon-well" style={{ background: "#dcfce7", color: "#15803d" }}>
              <Scale size={15} />
            </span>
          </div>
          <div className="kpi-value">{data.counts.regulatoryItems}</div>
          <div className="kpi-foot">
            {data.regulatoryItems[0]?.comment_deadline
              ? `Next deadline: ${data.regulatoryItems[0].comment_deadline}`
              : "No active regulatory deadline"}
          </div>
        </div>

        <div className={`kpi-card ${data.counts.sourcesFailing > 0 ? "kpi-rose" : "kpi-emerald"}`}>
          <div className="kpi-head">
            <span className="kpi-label">Source Health</span>
            <span
              className="icon-well"
              style={{
                background: data.counts.sourcesFailing > 0 ? "#fee2e2" : "#dcfce7",
                color: data.counts.sourcesFailing > 0 ? "#b91c1c" : "#15803d",
              }}
            >
              <Activity size={15} />
            </span>
          </div>
          <div className="kpi-value">
            {data.counts.sourcesHealthy}/{data.counts.sourcesTotal}
          </div>
          <div className="kpi-foot" style={{ color: data.counts.sourcesFailing > 0 ? "var(--red)" : "var(--green)", fontWeight: 600 }}>
            {data.counts.sourcesFailing > 0
              ? `${data.counts.sourcesFailing} monitoring gap(s) visible`
              : "All active sources healthy"}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <section className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <h2 className="section-title" style={{ margin: 0 }}>Priority Signals</h2>
            <Link href="/stories" style={{ fontSize: 12.5, color: "var(--accent)", fontWeight: 600 }}>
              View all stories →
            </Link>
          </div>
          {data.priorityStories.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--ink-muted)" }}>No stories yet for this profile.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {data.priorityStories.map((s) => (
                <Link key={s.id} href={`/stories/${s.id}`} className="story-link-card">
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
                    <strong style={{ fontSize: 13.5, lineHeight: 1.4 }}>{s.title}</strong>
                    <span className="score-pill" title={`Business relevance ${s.relevance_score}/100`}>
                      <span className="score-bar-track">
                        <span className="score-bar-fill" style={{ width: `${Math.min(100, Math.round(s.relevance_score))}%` }} />
                      </span>
                      <span className="mono">{s.relevance_score}</span>
                    </span>
                  </div>
                  <p style={{ margin: "7px 0 9px 0", fontSize: 12.5, color: "var(--ink-muted)" }}>
                    {s.canonical_summary}
                  </p>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <EvidenceBadge label={s.evidence_label} />
                    <StatusBadge status={s.status} safetyWatch={s.safety_watch === 1} />
                    <ActionBadge action={s.recommended_action} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="card">
            <h2 className="section-title">Topic Distribution (Persisted Stories)</h2>
            {data.topicDistribution.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--ink-muted)" }}>Load demo data to see topic distribution.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                {data.topicDistribution.map((t) => (
                  <div key={t.category}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                      <span style={{ textTransform: "capitalize", fontWeight: 600 }}>{t.category}</span>
                      <span className="mono" style={{ color: "var(--ink-muted)" }}>
                        {t.count} {t.count === 1 ? "story" : "stories"}
                      </span>
                    </div>
                    <div style={{ height: 8, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${Math.round((t.count / maxTopicCount) * 100)}%`,
                          height: "100%",
                          background: "linear-gradient(90deg, #3b82f6, #1d4ed8)",
                          borderRadius: 999,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="section-title">Monitoring Run & Gaps</h2>
            <div style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {data.lastRun ? <CheckCircle2 size={16} color="var(--green)" /> : <Clock size={16} color="var(--ink-muted)" />}
                <span>
                  Last run:{" "}
                  <strong>{data.lastRun?.finished_at ? formatIst(data.lastRun.finished_at) : "Not run yet"}</strong>
                </span>
              </div>
              {data.counts.sourcesFailing > 0 && (
                <div className="alert-banner alert-red" style={{ padding: "9px 12px", boxShadow: "none" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                    <AlertCircle size={15} />
                    <span>
                      {data.counts.sourcesFailing} source(s) unreachable or paywalled — never treated as &ldquo;all quiet&rdquo;.
                    </span>
                  </div>
                  <Link href="/sources" className="btn btn-sm">
                    Inspect
                  </Link>
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <h2 className="section-title">Recent Story Evolution</h2>
            {data.recentEvents.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--ink-muted)" }}>No story events logged yet.</p>
            ) : (
              <div className="timeline-list">
                {data.recentEvents.slice(0, 5).map((ev) => {
                  const isCorrection = ev.event_type.includes("correction") || ev.event_type.includes("superseded");
                  return (
                    <Link key={ev.id} href={`/stories/${ev.story_id}`} className="timeline-item">
                      <span className={`timeline-dot${isCorrection ? " timeline-dot-amber" : ""}`} />
                      <div style={{ fontSize: 12.5, fontWeight: 600 }}>{ev.title}</div>
                      <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 1 }}>{ev.description.slice(0, 110)}</div>
                      <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 2 }}>
                        {formatIst(ev.occurred_at)}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {data.corrections.length > 0 && (
        <section className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <ShieldAlert size={17} color="var(--amber)" />
            <h2 className="section-title" style={{ margin: 0 }}>Latest Corrections</h2>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {data.corrections.map((c) => (
              <div key={c.id} className="card-subtle" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div>
                  <strong>{c.story_title}</strong>
                  <div style={{ fontSize: 13, color: "var(--ink-muted)", marginTop: 2 }}>{c.change_summary}</div>
                </div>
                <Link href={`/stories/${c.story_id}`} className="btn btn-sm">
                  View History
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

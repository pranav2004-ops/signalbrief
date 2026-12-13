"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Layers,
  Scale,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";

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
    brief_summary?: string;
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
    story_category?: string;
    relevance_score?: number;
    event_type: string;
    title: string;
    description: string;
    occurred_at: string;
  }>;
  topicDistribution: Array<{ category: string; count: number }>;
}

const CATEGORY_COLORS: Record<string, { badge: string; bar: string }> = {
  safety: { badge: "badge-red", bar: "#dc2626" },
  procurement: { badge: "badge-amber", bar: "#d97706" },
  regulation: { badge: "badge-green", bar: "#16a34a" },
  market: { badge: "badge-blue", bar: "#3b82f6" },
};

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export default function OverviewPage() {
  const { orgId, refreshTick } = useSignalBrief();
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

  const totalTopics = Math.max(
    1,
    data.topicDistribution.reduce((sum, t) => sum + t.count, 0),
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Intelligence Overview</h1>
          <p className="page-subtitle">
            Real-time synthesis of monitored sources, story clusters, and high-priority signals.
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

      {/* 4-Column Compact Horizontal KPI Row (~90px tall) */}
      <div className="grid-4">
        <div className="kpi-card kpi-blue" style={{ padding: "12px 14px" }}>
          <div className="kpi-head">
            <span className="kpi-label">Volume Reduction</span>
            <span className="icon-well" style={{ background: "#eff6ff", color: "#2563eb", width: 26, height: 26 }}>
              <Layers size={14} />
            </span>
          </div>
          <div className="kpi-value" style={{ fontSize: 19, marginTop: 4 }}>
            {data.counts.articles} <span style={{ fontSize: 12, color: "var(--ink-muted)", fontWeight: 500 }}>docs →</span>{" "}
            {data.counts.stories} <span style={{ fontSize: 12, color: "var(--ink-muted)", fontWeight: 500 }}>stories</span>
          </div>
          <div className="kpi-foot" style={{ fontSize: 11.5 }}>{data.counts.highPriority} high-priority signals</div>
        </div>

        <div className="kpi-card kpi-amber" style={{ padding: "12px 14px" }}>
          <div className="kpi-head">
            <span className="kpi-label">Corrections Tracked</span>
            <span className="icon-well" style={{ background: "#fffbeb", color: "#d97706", width: 26, height: 26 }}>
              <ShieldAlert size={14} />
            </span>
          </div>
          <div className="kpi-value" style={{ fontSize: 19, marginTop: 4 }}>{data.counts.corrections}</div>
          <div className="kpi-foot" style={{ fontSize: 11.5 }}>
            {data.counts.corrections > 0 ? "Prior claims preserved" : "No retractions in last 24h"}
          </div>
        </div>

        <div className="kpi-card kpi-emerald" style={{ padding: "12px 14px" }}>
          <div className="kpi-head">
            <span className="kpi-label">Regulatory Watch</span>
            <span className="icon-well" style={{ background: "#dcfce7", color: "#15803d", width: 26, height: 26 }}>
              <Scale size={14} />
            </span>
          </div>
          <div className="kpi-value" style={{ fontSize: 19, marginTop: 4 }}>
            {data.counts.regulatoryItems > 0 ? data.counts.regulatoryItems : "Clear"}
          </div>
          <div className="kpi-foot" style={{ fontSize: 11.5 }}>
            {data.regulatoryItems[0]?.comment_deadline
              ? `Next deadline: ${data.regulatoryItems[0].comment_deadline}`
              : "AIS-156 / Battery Aadhaar: All clear"}
          </div>
        </div>

        <div className={`kpi-card ${data.counts.sourcesFailing > 0 ? "kpi-rose" : "kpi-emerald"}`} style={{ padding: "12px 14px" }}>
          <div className="kpi-head">
            <span className="kpi-label">Source Health</span>
            <span
              className="icon-well"
              style={{
                background: data.counts.sourcesFailing > 0 ? "#fee2e2" : "#dcfce7",
                color: data.counts.sourcesFailing > 0 ? "#b91c1c" : "#15803d",
                width: 26,
                height: 26,
              }}
            >
              <Activity size={14} />
            </span>
          </div>
          <div className="kpi-value" style={{ fontSize: 19, marginTop: 4 }}>
            {data.counts.sourcesHealthy}/{data.counts.sourcesTotal}
          </div>
          <div className="kpi-foot" style={{ fontSize: 11.5, color: data.counts.sourcesFailing > 0 ? "var(--red)" : "var(--green)", fontWeight: 600 }}>
            {data.counts.sourcesFailing > 0
              ? `${data.counts.sourcesFailing} monitoring gap(s)`
              : "All active sources healthy"}
          </div>
        </div>
      </div>

      {/* 2-Column Main Workspace: 65% Priority Signals | 35% Sidebar */}
      <div className="overview-workspace">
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
              {data.priorityStories.map((s) => {
                const catStyle = CATEGORY_COLORS[s.category] ?? { badge: "badge-slate", bar: "#64748b" };
                return (
                  <Link key={s.id} href={`/stories/${s.id}`} className="story-link-card">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span className={`badge ${catStyle.badge}`} style={{ textTransform: "uppercase", fontSize: 10.5 }}>
                          {s.category}
                        </span>
                        <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                          {formatRelativeTime(s.last_updated_at)}
                        </span>
                      </div>
                      <span className="badge badge-blue" style={{ fontWeight: 700 }}>
                        {Math.round(s.relevance_score)}%
                      </span>
                    </div>
                    <strong style={{ fontSize: 14, lineHeight: 1.4, display: "block" }}>{s.title}</strong>
                    <p style={{ margin: "6px 0 0 0", fontSize: 12.5, color: "var(--ink-muted)", lineHeight: 1.55 }}>
                      {s.brief_summary || s.canonical_summary}
                    </p>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="card">
            <h2 className="section-title">Topic Distribution</h2>
            {data.topicDistribution.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--ink-muted)", margin: 0 }}>No stories categorized yet.</p>
            ) : (
              <div>
                <div
                  style={{
                    display: "flex",
                    height: 12,
                    borderRadius: 999,
                    overflow: "hidden",
                    background: "#e2e8f0",
                    gap: 1,
                  }}
                >
                  {data.topicDistribution.map((t) => {
                    const color = (CATEGORY_COLORS[t.category] ?? { bar: "#64748b" }).bar;
                    const pct = Math.max(2, (t.count / totalTopics) * 100);
                    return (
                      <div
                        key={t.category}
                        title={`${t.category}: ${t.count} stories`}
                        style={{ width: `${pct}%`, background: color, height: "100%" }}
                      />
                    );
                  })}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 10, fontSize: 12 }}>
                  {data.topicDistribution.map((t) => {
                    const color = (CATEGORY_COLORS[t.category] ?? { bar: "#64748b" }).bar;
                    return (
                      <span key={t.category} style={{ display: "inline-flex", alignItems: "center", gap: 5, textTransform: "capitalize" }}>
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: color }} />
                        <span style={{ fontWeight: 600 }}>{t.category}</span>
                        <span className="mono" style={{ color: "var(--ink-muted)" }}>{t.count}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <section className="card" style={{ flex: 1 }}>
            <h2 className="section-title">Recent Story Evolution</h2>
            {data.recentEvents.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--ink-muted)", margin: 0 }}>No high-relevance story events logged yet.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {data.recentEvents.slice(0, 5).map((ev) => {
                  const cat = ev.story_category ?? "market";
                  const catStyle = CATEGORY_COLORS[cat] ?? { badge: "badge-slate", bar: "#64748b" };
                  return (
                    <Link key={ev.id} href={`/stories/${ev.story_id}`} className="story-link-card">
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 6 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className={`badge ${catStyle.badge}`} style={{ textTransform: "uppercase", fontSize: 10.5 }}>
                            {cat}
                          </span>
                          <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                            {formatRelativeTime(ev.occurred_at)}
                          </span>
                        </div>
                        {typeof ev.relevance_score === "number" && (
                          <span className="badge badge-blue" style={{ fontWeight: 700 }}>
                            {Math.round(ev.relevance_score)}%
                          </span>
                        )}
                      </div>
                      <strong style={{ fontSize: 14, lineHeight: 1.4, display: "block" }}>{ev.story_title || ev.title}</strong>
                      <p style={{ margin: "6px 0 0 0", fontSize: 12.5, color: "var(--ink-muted)", lineHeight: 1.55 }}>
                        {ev.description}
                      </p>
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

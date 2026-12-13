"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Globe, Plus } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";
import { formatIst } from "@/components/Badges";

interface SourceRow {
  id: string;
  name: string;
  source_type: string;
  url: string;
  language: string;
  source_category: string;
  authority_tier: string;
  enabled: number;
  poll_interval_minutes: number;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  consecutive_failures: number;
  status_mode: string;
  is_demo_data: number;
}

interface TrackedStoryRow {
  id: string;
  title: string;
  canonical_summary: string;
  relevance_score: number;
  relevance_explanation: string;
  evidence_label: string;
  recommended_action: string;
  last_updated_at: string;
  original_url: string;
  body_text: string;
  source_name: string;
}

export default function SourceMonitorPage() {
  const { orgId, refreshTick, triggerRefresh } = useSignalBrief();
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [trackedStories, setTrackedStories] = useState<TrackedStoryRow[]>([]);
  const [expandedStoryId, setExpandedStoryId] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncRunning, setSyncRunning] = useState(false);
  const [filter, setFilter] = useState<"all" | "gaps" | "healthy">("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newType, setNewType] = useState("rss");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/sources?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => setSources(d.sources ?? []));

    fetch(`/api/news-tracker?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => {
        setTrackedStories(d.recentStories ?? []);
        setLastSyncAt(d.scheduler?.lastRunAt ?? null);
        setSyncRunning(Boolean(d.scheduler?.running));
      });
  }, [orgId, refreshTick]);

  // Auto-refresh UI every 15 minutes (or after 5s if initial background sync is running)
  useEffect(() => {
    const delay = syncRunning ? 5000 : 15 * 60 * 1000;
    const timer = setTimeout(() => {
      triggerRefresh();
    }, delay);
    return () => clearTimeout(timer);
  }, [syncRunning, triggerRefresh, orgId]);

  const filtered = sources.filter((s) => {
    const isGap = s.consecutive_failures > 0 || s.status_mode === "unavailable" || s.enabled === 0;
    if (filter === "gaps" && !isGap) return false;
    if (filter === "healthy" && isGap) return false;
    if (typeFilter !== "all" && s.source_type !== typeFilter) return false;
    return true;
  });

  async function addSource(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId: orgId, name: newName, url: newUrl, sourceType: newType }),
    });
    const data = await res.json();
    if (res.ok) {
      setStatusMsg(`Added source "${data.source.name}".`);
      setNewName("");
      setNewUrl("");
      triggerRefresh();
    } else {
      setStatusMsg(`Failed: ${data.error}`);
    }
  }

  async function toggleSource(s: SourceRow) {
    await fetch(`/api/sources/${encodeURIComponent(s.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: s.enabled !== 1 }),
    });
    triggerRefresh();
  }

  async function runSourceNow(s: SourceRow) {
    setRunningId(s.id);
    try {
      const res = await fetch(`/api/sources/${encodeURIComponent(s.id)}/run`, { method: "POST" });
      const data = await res.json();
      setStatusMsg(
        data.ok
          ? `Checked "${s.name}" (${data.demoSourceChecked ? "demo fixture OK" : `${data.insertedCount ?? 0} new`}).`
          : `Source check reported error on "${s.name}": ${data.error ?? data.source?.last_error ?? "Unavailable"}`,
      );
      triggerRefresh();
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Source Monitor & Live News</h1>
          <p className="page-subtitle">
            Automated 15-minute news tracking across NDTV, ABP News, Economic Times, LiveMint, Google News, MS News, NYT, and BBC.
          </p>
        </div>
      </div>

      {statusMsg && <div className="alert-banner alert-blue">{statusMsg}</div>}

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2 className="section-title" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
              <Globe size={16} /> Automated Relevant News (Every 15 Minutes)
            </h2>
            <p style={{ fontSize: 12.5, color: "var(--ink-muted)", margin: 0 }}>
              Click any story to open its full SignalBrief briefing.
              {syncRunning
                ? " Syncing feeds in background..."
                : lastSyncAt
                  ? ` Last checked: ${formatIst(lastSyncAt)}`
                  : ""}
            </p>
          </div>
        </div>

        {trackedStories.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
            {trackedStories.map((item) => {
              const isExpanded = expandedStoryId === item.id;
              const briefText =
                item.canonical_summary &&
                item.canonical_summary.trim().toLowerCase() !== item.title.trim().toLowerCase()
                  ? item.canonical_summary
                  : item.body_text?.slice(0, 500) || item.canonical_summary;

              return (
                <div
                  key={item.id}
                  className="card-subtle"
                  style={{ padding: 12, cursor: "pointer" }}
                  onClick={() => setExpandedStoryId(isExpanded ? null : item.id)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: "var(--ink)" }}>{item.title}</div>
                    <span className="badge badge-blue" style={{ whiteSpace: "nowrap" }}>
                      {item.relevance_score}/100
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginTop: 4 }}>
                    {item.source_name} • {formatIst(item.last_updated_at)}
                  </div>

                  {isExpanded && (
                    <div
                      style={{
                        marginTop: 10,
                        paddingTop: 10,
                        borderTop: "1px solid var(--border)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div>
                        <strong style={{ fontSize: 12 }}>News Briefing:</strong>
                        <p style={{ fontSize: 13, margin: "4px 0 0", lineHeight: 1.55, color: "var(--ink)" }}>
                          {briefText}
                        </p>
                      </div>
                      {item.relevance_explanation && (
                        <div>
                          <strong style={{ fontSize: 12 }}>Why It Matters to Your Company:</strong>
                          <p style={{ fontSize: 12.5, margin: "4px 0 0", color: "var(--ink-soft)" }}>
                            {item.relevance_explanation}
                          </p>
                        </div>
                      )}
                      <div style={{ display: "flex", gap: 12, alignItems: "center", fontSize: 12, marginTop: 4 }}>
                        <Link href={`/stories/${item.id}`} className="btn btn-sm btn-primary">
                          Open Full Briefing & Evidence
                        </Link>
                        {item.original_url && (
                          <a href={item.original_url} target="_blank" rel="noreferrer">
                            Read original article ↗
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p style={{ fontSize: 13, color: "var(--ink-muted)", marginTop: 12, marginBottom: 0 }}>
            {syncRunning
              ? "Scanning national and international news feeds for your company profile..."
              : "No relevant live news stories matched yet. Automatic scan runs every 15 minutes."}
          </p>
        )}
      </section>

      <section className="card">
        <h2 className="section-title">Add Live Source (RSS / Atom / Public HTML / PDF URL)</h2>
        <form onSubmit={addSource} style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <input
            className="input"
            style={{ maxWidth: 240 }}
            required
            placeholder="Source name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <select className="select" style={{ width: 120 }} value={newType} onChange={(e) => setNewType(e.target.value)}>
            <option value="rss">RSS / Atom</option>
            <option value="html">HTML Page</option>
            <option value="pdf">PDF URL</option>
          </select>
          <input
            className="input"
            style={{ flex: 1, minWidth: 260 }}
            type="url"
            required
            placeholder="https://example.com/feed.xml"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm">
            <Plus size={14} /> Add Source
          </button>
        </form>
      </section>

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className={`btn btn-sm ${filter === "all" ? "btn-primary" : ""}`} onClick={() => setFilter("all")}>
              All ({sources.length})
            </button>
            <button type="button" className={`btn btn-sm ${filter === "healthy" ? "btn-primary" : ""}`} onClick={() => setFilter("healthy")}>
              Healthy
            </button>
            <button type="button" className={`btn btn-sm ${filter === "gaps" ? "btn-primary" : ""}`} onClick={() => setFilter("gaps")}>
              Monitoring Gaps / Errors
            </button>
          </div>
          <select className="select" style={{ width: "auto" }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="all">All Types</option>
            <option value="rss">RSS</option>
            <option value="html">HTML</option>
            <option value="pdf">PDF</option>
          </select>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Source</th>
                <th>Type</th>
                <th>Last Success</th>
                <th>Health / Latest Error</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{s.name}</div>
                    <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>{s.url}</div>
                  </td>
                  <td>
                    <span className="badge badge-slate">{s.source_type}</span>
                  </td>
                  <td style={{ fontSize: 12 }}>{s.last_success_at ? formatIst(s.last_success_at) : "Never"}</td>
                  <td>
                    {s.last_error ? (
                      <span style={{ color: "var(--red)", fontSize: 12 }}>
                        {s.last_error} ({s.consecutive_failures} failures)
                      </span>
                    ) : s.enabled === 0 ? (
                      <span className="badge badge-slate">Disabled</span>
                    ) : (
                      <span className="badge badge-green">Healthy</span>
                    )}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={runningId === s.id}
                        onClick={() => void runSourceNow(s)}
                      >
                        Run Now
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => void toggleSource(s)}>
                        {s.enabled === 1 ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

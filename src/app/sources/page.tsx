"use client";

import React, { useEffect, useState } from "react";
import { Play, Plus } from "lucide-react";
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

export default function SourceMonitorPage() {
  const { orgId, refreshTick, triggerRefresh } = useSignalBrief();
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [filter, setFilter] = useState<"all" | "live" | "demo" | "gaps" | "healthy">("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [fetchingLiveAll, setFetchingLiveAll] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newType, setNewType] = useState("rss");
  const [manualTitle, setManualTitle] = useState("");
  const [manualText, setManualText] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const [manualLoading, setManualLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/sources?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => setSources(d.sources ?? []));
  }, [orgId, refreshTick]);

  const filtered = sources.filter((s) => {
    const isGap = s.consecutive_failures > 0 || s.status_mode === "unavailable" || s.enabled === 0;
    if (filter === "live" && s.is_demo_data !== 0) return false;
    if (filter === "demo" && s.is_demo_data !== 1) return false;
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

  async function runManualIngest(e: React.FormEvent) {
    e.preventDefault();
    setManualLoading(true);
    try {
      const mode = manualUrl.trim() && !manualText.trim() ? "url" : "text";
      const res = await fetch("/api/ingest/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          organizationId: orgId,
          url: manualUrl.trim() || undefined,
          title: manualTitle.trim() || undefined,
          bodyText: manualText.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setStatusMsg(
          `Ingested into story ${data.storyId}${data.llmEnriched ? " (OpenRouter semantic enrichment applied)" : ""}.`,
        );
        setManualTitle("");
        setManualText("");
        setManualUrl("");
        triggerRefresh();
      } else {
        setStatusMsg(`Manual ingest failed: ${data.error ?? "Unknown error"}`);
      }
    } finally {
      setManualLoading(false);
    }
  }

  async function fetchAllLiveSources() {
    const liveList = sources.filter((s) => s.is_demo_data === 0 && s.enabled === 1);
    if (liveList.length === 0) {
      setStatusMsg("No live public sources configured yet for this profile.");
      return;
    }
    setFetchingLiveAll(true);
    let totalNew = 0;
    let okCount = 0;
    let failCount = 0;
    try {
      for (const s of liveList) {
        const res = await fetch(`/api/sources/${encodeURIComponent(s.id)}/run`, { method: "POST" });
        const data = await res.json();
        if (data.ok) {
          okCount += 1;
          totalNew += Number(data.insertedCount ?? 0);
        } else {
          failCount += 1;
        }
      }
      setStatusMsg(
        `Checked ${liveList.length} live public source(s): ${okCount} succeeded (${totalNew} new items ingested), ${failCount} failed.`,
      );
      triggerRefresh();
    } finally {
      setFetchingLiveAll(false);
    }
  }

  async function dispatchSchedule(scheduleId: string) {
    setRunningId(scheduleId);
    try {
      const res = await fetch("/api/schedules/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleId, organizationId: orgId }),
      });
      const data = await res.json();
      setStatusMsg(`Schedule "${scheduleId}" executed via ${data.dispatchedVia}.`);
      triggerRefresh();
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Source Monitor & Schedules</h1>
          <p className="page-subtitle">
            Transparent separation between active demo sources, configured feeds, and unavailable monitoring gaps.
          </p>
        </div>
      </div>

      {statusMsg && <div className="alert-banner alert-blue">{statusMsg}</div>}

      <section className="card">
        <h2 className="section-title">Scheduled Intelligence Jobs (Asia/Kolkata)</h2>
        <div className="grid-3">
          {[
            { id: "morning-briefing", label: "Morning Briefing", cron: "0 8 * * 1-5 (08:00 IST)" },
            { id: "monitoring-cycle", label: "Monitoring Cycle", cron: "*/30 * * * * (30 min)" },
            { id: "weekly-trend-review", label: "Weekly Trend Review", cron: "30 8 * * 1 (Mon 08:30 IST)" },
          ].map((sch) => (
            <div key={sch.id} className="card-subtle" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{sch.label}</div>
                <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>{sch.cron}</div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={runningId === sch.id}
                onClick={() => void dispatchSchedule(sch.id)}
              >
                <Play size={13} /> Run Now
              </button>
            </div>
          ))}
        </div>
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
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10, alignItems: "center" }}>
          <span style={{ fontSize: 12, color: "var(--ink-muted)", fontWeight: 600 }}>Optional live public feed presets:</span>
          {[
            { name: "CleanTechnica EV (Live RSS)", type: "rss", url: "https://cleantechnica.com/feed/" },
            { name: "Electrek EV (Live RSS)", type: "rss", url: "https://electrek.co/feed/" },
          ].map((preset) => (
            <button
              key={preset.url}
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setNewName(preset.name);
                setNewType(preset.type);
                setNewUrl(preset.url);
              }}
            >
              Use {preset.name}
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="section-title">Instant Manual Ingest (URL or Raw Text + Live OpenRouter Enrichment)</h2>
        <form onSubmit={runManualIngest} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="grid-2">
            <input
              className="input"
              placeholder="Title (required for pasted text)"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
            />
            <input
              className="input"
              type="url"
              placeholder="Optional public URL (SSRF-guarded HTML / RSS / PDF)"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
            />
          </div>
          <textarea
            className="textarea"
            rows={3}
            placeholder="Paste an arbitrary EV / battery / regulatory update to test real-time claim extraction, clustering, and OpenRouter relevance scoring..."
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
          />
          <div>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={manualLoading || (!manualUrl.trim() && (!manualTitle.trim() || !manualText.trim()))}
            >
              <Play size={13} /> {manualLoading ? "Analyzing..." : "Ingest & Analyze Now"}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className={`btn btn-sm ${filter === "all" ? "btn-primary" : ""}`} onClick={() => setFilter("all")}>
              All ({sources.length})
            </button>
            <button type="button" className={`btn btn-sm ${filter === "live" ? "btn-primary" : ""}`} onClick={() => setFilter("live")}>
              Live Public ({sources.filter((s) => s.is_demo_data === 0).length})
            </button>
            <button type="button" className={`btn btn-sm ${filter === "demo" ? "btn-primary" : ""}`} onClick={() => setFilter("demo")}>
              Synthetic Demo ({sources.filter((s) => s.is_demo_data === 1).length})
            </button>
            <button type="button" className={`btn btn-sm ${filter === "healthy" ? "btn-primary" : ""}`} onClick={() => setFilter("healthy")}>
              Healthy
            </button>
            <button type="button" className={`btn btn-sm ${filter === "gaps" ? "btn-primary" : ""}`} onClick={() => setFilter("gaps")}>
              Monitoring Gaps / Errors
            </button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={fetchingLiveAll}
              onClick={() => void fetchAllLiveSources()}
            >
              <Play size={13} /> {fetchingLiveAll ? "Fetching Live Feeds..." : "Fetch Live Public Sources"}
            </button>
            <select className="select" style={{ width: "auto" }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="all">All Types</option>
            <option value="rss">RSS</option>
            <option value="html">HTML</option>
            <option value="pdf">PDF</option>
            <option value="social">Social</option>
            <option value="slack_demo">Slack Demo</option>
            <option value="telegram">Telegram</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Source &amp; Origin</th>
                <th>Type / Provenance</th>
                <th>Last Attempt / Success</th>
                <th>Health / Latest Error</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{s.name}</div>
                    {s.is_demo_data === 0 && !s.url.includes("demo.signalbrief.local") ? (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mono"
                        style={{ fontSize: 11, color: "var(--accent)", textDecoration: "underline" }}
                      >
                        {s.url}
                      </a>
                    ) : (
                      <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>{s.url}</div>
                    )}
                  </td>
                  <td>
                    <span className="badge badge-slate">{s.source_type}</span>{" "}
                    <span className={`badge ${s.is_demo_data === 0 ? "badge-green" : "badge-amber"}`}>
                      {s.is_demo_data === 0 ? "LIVE PUBLIC" : "SYNTHETIC DEMO"}
                    </span>
                  </td>
                  <td style={{ fontSize: 12 }}>
                    <div>Success: {s.last_success_at ? formatIst(s.last_success_at) : "Never"}</div>
                    <div style={{ color: "var(--ink-muted)", fontSize: 11 }}>
                      Attempt: {s.last_attempt_at ? formatIst(s.last_attempt_at) : "Not run yet"}
                    </div>
                  </td>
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

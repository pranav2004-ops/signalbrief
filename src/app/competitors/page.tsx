"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Eye } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";

type MaturityType = "Commercial / CapEx" | "Early Stage / R&D" | "Policy / Macro";
type ViewFilter = "all" | MaturityType;

interface CompetitorStoryRow {
  id: string;
  title: string;
  category: string;
  relevance_score: number;
  entityTag: string;
  maturity: MaturityType;
  strategicTakeaway: string;
  primarySource: string;
  publishedAt: string;
}

const MATURITY_BADGE_CLASS: Record<MaturityType, string> = {
  "Commercial / CapEx": "badge-green",
  "Early Stage / R&D": "badge-amber",
  "Policy / Macro": "badge-blue",
};

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "recent";
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export default function CompetitorsPage() {
  const { orgId, refreshTick } = useSignalBrief();
  const [stories, setStories] = useState<CompetitorStoryRow[]>([]);
  const [filter, setFilter] = useState<ViewFilter>("all");
  const [showMuted, setShowMuted] = useState(false);
  const [trackedIds, setTrackedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetch(`/api/stories?orgId=${encodeURIComponent(orgId)}&category=market`)
      .then((r) => r.json())
      .then((d) => setStories(d.stories ?? []));
  }, [orgId, refreshTick]);

  const highSignal = useMemo(
    () => stories.filter((s) => s.relevance_score >= 60),
    [stories],
  );

  const mutedLowSignal = useMemo(
    () => stories.filter((s) => s.relevance_score < 60),
    [stories],
  );

  const counts = useMemo(() => {
    return {
      all: highSignal.length,
      commercial: highSignal.filter((s) => s.maturity === "Commercial / CapEx").length,
      early: highSignal.filter((s) => s.maturity === "Early Stage / R&D").length,
      policy: highSignal.filter((s) => s.maturity === "Policy / Macro").length,
    };
  }, [highSignal]);

  const visibleStories = useMemo(() => {
    if (filter === "all") return highSignal;
    return highSignal.filter((s) => s.maturity === filter);
  }, [highSignal, filter]);

  async function handleTrackCompetitor(e: React.MouseEvent, story: CompetitorStoryRow) {
    e.preventDefault();
    e.stopPropagation();
    setTrackedIds((prev) => ({ ...prev, [story.id]: true }));
    await fetch(`/api/stories/${encodeURIComponent(story.id)}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedbackType: "watch", organizationId: orgId }),
    });
  }

  function renderCard(s: CompetitorStoryRow) {
    const isTracked = Boolean(trackedIds[s.id]);
    const badgeClass = MATURITY_BADGE_CLASS[s.maturity] ?? "badge-slate";

    return (
      <article
        key={s.id}
        className="card"
        style={{
          padding: "16px 18px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span className="badge badge-slate" style={{ fontWeight: 700 }}>
                {s.entityTag}
              </span>
              <span className={`badge ${badgeClass}`}>{s.maturity}</span>
            </div>
            <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: "var(--accent)" }}>
              {Math.round(s.relevance_score)}% Relevance
            </span>
          </div>

          <Link
            href={`/stories/${s.id}`}
            style={{
              display: "block",
              marginTop: 10,
              fontSize: 15,
              fontWeight: 700,
              lineHeight: 1.4,
              color: "var(--ink)",
              textDecoration: "none",
            }}
          >
            {s.title}
          </Link>

          <p style={{ margin: "8px 0 0 0", fontSize: 13, lineHeight: 1.55, color: "var(--ink-soft)" }}>
            <strong>Impact:</strong> {s.strategicTakeaway}
          </p>
        </div>

        <div
          style={{
            paddingTop: 10,
            borderTop: "1px solid var(--border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            fontSize: 12,
            color: "var(--ink-muted)",
          }}
        >
          <span>
            {s.primarySource} · {formatRelativeTime(s.publishedAt)}
          </span>
          <button
            type="button"
            className={`btn btn-sm ${isTracked ? "btn-primary" : ""}`}
            onClick={(e) => void handleTrackCompetitor(e, s)}
          >
            {isTracked ? (
              <>
                <Check size={13} /> Tracking
              </>
            ) : (
              <>
                <Eye size={13} /> Track Competitor
              </>
            )}
          </button>
        </div>
      </article>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Competitors &amp; Technology Claims</h1>
          <p className="page-subtitle">
            Separates commercially ready capacity shifts from early-stage R&amp;D, funding, and policy moves.
          </p>
        </div>
      </div>

      {/* Top Filter / View Toggle */}
      <div className="card" style={{ padding: "12px 16px", display: "flex", flexWrap: "wrap", gap: 8 }}>
        {[
          { id: "all" as ViewFilter, label: `All Signals (${counts.all})` },
          { id: "Commercial / CapEx" as ViewFilter, label: `Commercially Ready / CapEx (${counts.commercial})` },
          { id: "Early Stage / R&D" as ViewFilter, label: `Early R&D / Funding (${counts.early})` },
          { id: "Policy / Macro" as ViewFilter, label: `Policy & Tariffs (${counts.policy})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`btn btn-sm ${filter === tab.id ? "btn-primary" : ""}`}
            onClick={() => setFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visibleStories.length === 0 ? (
        <div className="card" style={{ fontSize: 13, color: "var(--ink-muted)" }}>
          No high-signal competitor or market moves in this category yet.
        </div>
      ) : (
        <div className="stories-grid">{visibleStories.map(renderCard)}</div>
      )}

      {/* Collapsed Low-Signal Mentions Drawer */}
      {mutedLowSignal.length > 0 && (
        <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowMuted((v) => !v)}
            >
              {showMuted
                ? `Hide Unverified Low-Signal Mentions (${mutedLowSignal.length} muted)`
                : `Unverified Low-Signal Mentions (${mutedLowSignal.length} muted)`}
            </button>
          </div>
          {showMuted && <div className="stories-grid">{mutedLowSignal.map(renderCard)}</div>}
        </section>
      )}
    </div>
  );
}

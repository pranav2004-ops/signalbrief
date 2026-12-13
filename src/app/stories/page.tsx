"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bookmark,
  ExternalLink,
  Share2,
  X,
} from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";

interface StoryArticleRef {
  id: string;
  title: string;
  source_name: string;
  canonical_url: string;
  published_at: string | null;
  relationship_type: string;
}

interface StoryClaimRef {
  id: string;
  claim_text: string;
  claim_status: string;
}

interface StoryListItem {
  id: string;
  title: string;
  canonical_summary: string;
  whatHappened: string;
  businessImpact: string;
  category: string;
  status: string;
  relevance_score: number;
  relevance_explanation: string;
  evidence_label: string;
  evidence_explanation: string;
  recommended_action: string;
  safety_watch: number;
  last_updated_at: string;
  articleCount: number;
  independentSourceCount: number;
  independenceGroups: string[];
  correctionCount: number;
  activeClaims: StoryClaimRef[];
  supersededClaims: StoryClaimRef[];
  articles: StoryArticleRef[];
}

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

function getActionLabel(s: StoryListItem): "Escalate" | "Monitor" {
  if (
    s.safety_watch === 1 ||
    s.recommended_action.toLowerCase().includes("escalate") ||
    (s.category === "safety" && s.relevance_score >= 70)
  ) {
    return "Escalate";
  }
  return "Monitor";
}

export default function StoriesListPage() {
  const { orgId, refreshTick, triggerRefresh } = useSignalBrief();
  const [allStories, setAllStories] = useState<StoryListItem[]>([]);
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState<string>("");
  const [showNoise, setShowNoise] = useState(false);
  const [drawerStory, setDrawerStory] = useState<StoryListItem | null>(null);
  const [bookmarkedIds, setBookmarkedIds] = useState<Record<string, boolean>>({});
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams({ orgId, category: "all" });
    fetch(`/api/stories?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => setAllStories(d.stories ?? []));
  }, [orgId, refreshTick]);

  const visibleBase = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allStories.filter((s) => {
      if (dismissedIds[s.id]) return false;
      if (!q) return true;
      return `${s.title} ${s.whatHappened} ${s.businessImpact}`.toLowerCase().includes(q);
    });
  }, [allStories, dismissedIds, query]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: visibleBase.length,
      safety: 0,
      procurement: 0,
      regulation: 0,
      market: 0,
    };
    for (const s of visibleBase) {
      counts[s.category] = (counts[s.category] ?? 0) + 1;
    }
    return counts;
  }, [visibleBase]);

  const filteredStories = useMemo(() => {
    return visibleBase.filter((s) => (category === "all" ? true : s.category === category));
  }, [visibleBase, category]);

  const actionRequired = useMemo(
    () => filteredStories.filter((s) => getActionLabel(s) === "Escalate"),
    [filteredStories],
  );

  const developingSignals = useMemo(
    () => filteredStories.filter((s) => getActionLabel(s) !== "Escalate" && s.relevance_score >= 50),
    [filteredStories],
  );

  const mutedNoise = useMemo(
    () => filteredStories.filter((s) => getActionLabel(s) !== "Escalate" && s.relevance_score < 50),
    [filteredStories],
  );

  function showToastMsg(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }

  async function handleBookmark(e: React.MouseEvent, story: StoryListItem) {
    e.stopPropagation();
    setBookmarkedIds((prev) => ({ ...prev, [story.id]: !prev[story.id] }));
    await fetch(`/api/stories/${encodeURIComponent(story.id)}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedbackType: "watch", organizationId: orgId }),
    });
    showToastMsg(`Bookmarked "${story.title.slice(0, 48)}..."`);
  }

  async function handleShare(e: React.MouseEvent, story: StoryListItem) {
    e.stopPropagation();
    const text = `${story.title}\n${story.whatHappened}\n${story.businessImpact}`;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    }
    showToastMsg("Copied story summary for Slack / Email.");
  }

  async function handleDismiss(e: React.MouseEvent, story: StoryListItem) {
    e.stopPropagation();
    setDismissedIds((prev) => ({ ...prev, [story.id]: true }));
    if (drawerStory?.id === story.id) setDrawerStory(null);
    await fetch(`/api/stories/${encodeURIComponent(story.id)}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedbackType: "dismiss", organizationId: orgId }),
    });
    triggerRefresh();
    showToastMsg("Story dismissed from active feed.");
  }

  function renderStoryCard(s: StoryListItem, isUrgent: boolean) {
    const actionLabel = getActionLabel(s);
    const isHighConfidence = s.evidence_label === "High";

    return (
      <article
        key={s.id}
        className={`story-card-triage${isUrgent ? " story-card-urgent" : ""}`}
        onClick={() => setDrawerStory(s)}
      >
        {/* Point 1: Headline + Category Pill + Match/Confidence + Quick Actions */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6, alignItems: "center" }}>
              <span className="badge badge-slate" style={{ textTransform: "uppercase", fontSize: 10.5 }}>
                {s.category}
              </span>
              <span className="badge badge-blue">{Math.round(s.relevance_score)}% Match</span>
              {isHighConfidence && <span className="badge badge-green">High Confidence</span>}
            </div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, lineHeight: 1.38, color: "var(--ink)" }}>
              {s.title}
            </h3>
          </div>

          <div className="story-quick-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn btn-sm"
              title="Bookmark story"
              aria-label="Bookmark story"
              onClick={(e) => void handleBookmark(e, s)}
              style={{ padding: "4px 6px", color: bookmarkedIds[s.id] ? "var(--accent)" : undefined }}
            >
              <Bookmark size={14} />
            </button>
            <button
              type="button"
              className="btn btn-sm"
              title="Copy summary to share"
              aria-label="Share story"
              onClick={(e) => void handleShare(e, s)}
              style={{ padding: "4px 6px" }}
            >
              <Share2 size={14} />
            </button>
            <button
              type="button"
              className="btn btn-sm"
              title="Dismiss story"
              aria-label="Dismiss story"
              onClick={(e) => void handleDismiss(e, s)}
              style={{ padding: "4px 6px" }}
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Point 2: 2-Line "So What?" Summary */}
        <div
          style={{
            marginTop: 8,
            fontSize: 13,
            lineHeight: 1.5,
            color: "var(--ink-soft)",
            maxWidth: "75ch",
            display: "flex",
            flexDirection: "column",
            gap: 3,
          }}
        >
          <div>{s.whatHappened}</div>
          <div style={{ color: "var(--ink-muted)" }}>{s.businessImpact}</div>
        </div>

        {/* Point 3: Compact Metadata Footer */}
        <div
          style={{
            marginTop: 10,
            paddingTop: 8,
            borderTop: "1px solid var(--border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 12,
            color: "var(--ink-muted)",
          }}
        >
          <span>
            {s.articleCount} {s.articleCount === 1 ? "source" : "sources"} · {formatRelativeTime(s.last_updated_at)}
          </span>
          <span className={`badge ${actionLabel === "Escalate" ? "badge-red" : "badge-slate"}`}>
            {actionLabel}
          </span>
        </div>
      </article>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Story Intelligence</h1>
          <p className="page-subtitle">Triaged industry developments grouped by urgency. Click any card for full lineage &amp; claims.</p>
        </div>
      </div>

      {toast && <div className="alert-banner alert-blue">{toast}</div>}

      {/* Counted Category Tabs + Search */}
      <div className="card" style={{ padding: "12px 16px", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {[
            { id: "all", label: `All (${categoryCounts.all})` },
            { id: "safety", label: `Safety (${categoryCounts.safety})` },
            { id: "procurement", label: `Procurement (${categoryCounts.procurement})` },
            { id: "regulation", label: `Regulation (${categoryCounts.regulation})` },
            { id: "market", label: `Market (${categoryCounts.market})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`btn btn-sm ${category === tab.id ? "btn-primary" : ""}`}
              onClick={() => setCategory(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <input
          className="input"
          style={{ maxWidth: 260, padding: "5px 10px", fontSize: 13 }}
          placeholder="Filter stories..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {/* Action Required Zone */}
      {actionRequired.length > 0 && (
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--red)" }}>
            <AlertTriangle size={14} /> Action Required ({actionRequired.length})
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {actionRequired.map((s) => renderStoryCard(s, true))}
          </div>
        </section>
      )}

      {/* Main Feed: Developing Signals (2-column desktop grid) */}
      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--ink-muted)" }}>
          Developing Signals ({developingSignals.length})
        </div>
        {developingSignals.length === 0 ? (
          <div className="card" style={{ fontSize: 13, color: "var(--ink-muted)" }}>
            No high-signal stories in this category.
          </div>
        ) : (
          <div className="stories-grid">{developingSignals.map((s) => renderStoryCard(s, false))}</div>
        )}
      </section>

      {/* Low-Relevance Noise Toggle */}
      {mutedNoise.length > 0 && (
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowNoise((v) => !v)}
            >
              {showNoise
                ? `Hide Ecosystem Noise (${mutedNoise.length} muted)`
                : `Ecosystem Noise (${mutedNoise.length} muted)`}
            </button>
          </div>
          {showNoise && <div className="stories-grid">{mutedNoise.map((s) => renderStoryCard(s, false))}</div>}
        </section>
      )}

      {/* Slide-Over Detail Drawer */}
      {drawerStory && (
        <div className="drawer-backdrop" onClick={() => setDrawerStory(null)}>
          <aside className="drawer-panel" onClick={(e) => e.stopPropagation()} aria-label="Story Details">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                  <span className="badge badge-slate" style={{ textTransform: "uppercase" }}>
                    {drawerStory.category}
                  </span>
                  <span className="badge badge-blue">{Math.round(drawerStory.relevance_score)}% Match</span>
                  {drawerStory.evidence_label === "High" && (
                    <span className="badge badge-green">High Confidence</span>
                  )}
                </div>
                <h2 style={{ margin: 0, fontSize: 18, lineHeight: 1.35 }}>{drawerStory.title}</h2>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setDrawerStory(null)} aria-label="Close drawer">
                <X size={16} />
              </button>
            </div>

            <div className="card-subtle" style={{ fontSize: 13.5, lineHeight: 1.6 }}>
              <div style={{ marginBottom: 6 }}>
                <strong>What happened:</strong> {drawerStory.whatHappened}
              </div>
              <div>
                <strong>Business impact:</strong> {drawerStory.businessImpact}
              </div>
            </div>

            <div>
              <h3 className="section-title" style={{ fontSize: 13, marginBottom: 8 }}>
                Source Lineage ({drawerStory.independentSourceCount} independent)
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {drawerStory.articles.map((art) => (
                  <div key={art.id} className="card-subtle" style={{ padding: "8px 12px", fontSize: 12.5 }}>
                    <div style={{ fontWeight: 600 }}>{art.source_name}</div>
                    <a
                      href={art.canonical_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--accent)", display: "inline-flex", alignItems: "center", gap: 4, marginTop: 2 }}
                    >
                      {art.title} <ExternalLink size={12} />
                    </a>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="section-title" style={{ fontSize: 13, marginBottom: 8 }}>
                Extracted Claims ({drawerStory.activeClaims.length})
              </h3>
              {drawerStory.activeClaims.length === 0 ? (
                <p style={{ fontSize: 12.5, color: "var(--ink-muted)", margin: 0 }}>No structured claims extracted yet.</p>
              ) : (
                <ul style={{ margin: "0 0 0 18px", padding: 0, fontSize: 13, lineHeight: 1.55, display: "flex", flexDirection: "column", gap: 6 }}>
                  {drawerStory.activeClaims.map((c) => (
                    <li key={c.id}>{c.claim_text}</li>
                  ))}
                </ul>
              )}
            </div>

            <div style={{ marginTop: "auto", paddingTop: 12, borderTop: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Link href={`/stories/${drawerStory.id}`} className="btn btn-primary btn-sm">
                Open Full Story Page
              </Link>
              <button type="button" className="btn btn-sm" onClick={() => setDrawerStory(null)}>
                Close
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

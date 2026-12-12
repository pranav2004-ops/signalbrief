"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSignalBrief } from "@/lib/ui-context";
import { EvidenceBadge, StatusBadge, formatIst } from "@/components/Badges";

interface StoryListItem {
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
  last_updated_at: string;
  articleCount: number;
  independentSourceCount: number;
  correctionCount: number;
}

export default function StoriesListPage() {
  const { orgId, refreshTick } = useSignalBrief();
  const [stories, setStories] = useState<StoryListItem[]>([]);
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState<string>("");

  useEffect(() => {
    const params = new URLSearchParams({ orgId, category });
    if (query.trim()) params.set("q", query.trim());
    fetch(`/api/stories?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => setStories(d.stories ?? []));
  }, [orgId, category, query, refreshTick]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Story Intelligence Graph</h1>
          <p className="page-subtitle">
            Deduplicated evolving stories linking source articles, independent lineages, claims, and corrections.
          </p>
        </div>
      </div>

      <div className="card" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <input
          className="input"
          style={{ maxWidth: 320 }}
          placeholder="Search stories, entities, or claims..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {["all", "procurement", "regulation", "safety", "market"].map((cat) => (
          <button
            key={cat}
            type="button"
            className={`btn btn-sm ${category === cat ? "btn-primary" : ""}`}
            onClick={() => setCategory(cat)}
          >
            {cat.toUpperCase()}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {stories.map((s) => (
          <Link key={s.id} href={`/stories/${s.id}`} className="card" style={{ display: "block" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--accent)" }}>{s.title}</h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                  <EvidenceBadge label={s.evidence_label} />
                  <StatusBadge status={s.status} safetyWatch={s.safety_watch === 1} />
                  {s.correctionCount > 0 && <span className="badge badge-amber">{s.correctionCount} Correction(s)</span>}
                  <span className="badge badge-slate">
                    {s.articleCount} article(s) · {s.independentSourceCount} independent lineage(s)
                  </span>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: "var(--accent)" }}>
                  {s.relevance_score}/100
                </div>
                <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>{s.recommended_action}</div>
              </div>
            </div>
            <p style={{ margin: "10px 0 6px 0", fontSize: 13.5 }}>{s.canonical_summary}</p>
            <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              {s.evidence_explanation} · Updated {formatIst(s.last_updated_at)}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

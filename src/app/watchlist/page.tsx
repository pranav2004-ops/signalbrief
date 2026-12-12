"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSignalBrief } from "@/lib/ui-context";
import { EvidenceBadge, formatIst } from "@/components/Badges";

interface WatchItem {
  id: string;
  story_id: string | null;
  topic_name: string;
  reason: string;
  status: string;
  evidence_label: string | null;
  relevance_score: number | null;
  created_at: string;
}

export default function WatchlistPage() {
  const { orgId, refreshTick } = useSignalBrief();
  const [items, setItems] = useState<WatchItem[]>([]);

  useEffect(() => {
    fetch(`/api/dashboard?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => setItems(d.watchlist ?? []));
  }, [orgId, refreshTick]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Low-Confidence & Analyst Watchlist</h1>
          <p className="page-subtitle">
            Rumours and early signals tracked without treating unverified claims as confirmed facts.
          </p>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card">No active watchlist items. Mark any story &ldquo;Watch this&rdquo; or load the demo workspace.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {items.map((w) => (
            <div key={w.id} className="card">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <div>
                  <strong style={{ fontSize: 15 }}>{w.topic_name}</strong>
                  <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                    {w.evidence_label && <EvidenceBadge label={w.evidence_label} />}
                    {w.relevance_score !== null && (
                      <span className="badge badge-blue">Relevance: {w.relevance_score}/100</span>
                    )}
                    <span className="badge badge-slate">Status: {w.status}</span>
                  </div>
                </div>
                {w.story_id && (
                  <Link href={`/stories/${w.story_id}`} className="btn btn-sm">
                    Inspect Story
                  </Link>
                )}
              </div>
              <p style={{ margin: "8px 0 4px 0", fontSize: 13 }}>{w.reason}</p>
              <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                Added {formatIst(w.created_at)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

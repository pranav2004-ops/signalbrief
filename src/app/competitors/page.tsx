"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSignalBrief } from "@/lib/ui-context";
import { EvidenceBadge, StatusBadge } from "@/components/Badges";

interface StoryRow {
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
  missingEvidence: string[];
}

export default function CompetitorsPage() {
  const { orgId, refreshTick } = useSignalBrief();
  const [stories, setStories] = useState<StoryRow[]>([]);

  useEffect(() => {
    fetch(`/api/stories?orgId=${encodeURIComponent(orgId)}&category=market`)
      .then((r) => r.json())
      .then((d) => setStories(d.stories ?? []));
  }, [orgId, refreshTick]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Competitors & Technology Claims</h1>
          <p className="page-subtitle">
            Separates unverified company lab announcements from commercially ready capacity shifts.
          </p>
        </div>
      </div>

      {stories.length === 0 ? (
        <div className="card">No competitor or market stories yet for this organization.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {stories.map((s) => (
            <article key={s.id} className="card">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                <div>
                  <Link href={`/stories/${s.id}`} style={{ fontSize: 16, fontWeight: 700, color: "var(--accent)" }}>
                    {s.title}
                  </Link>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                    <EvidenceBadge label={s.evidence_label} />
                    <StatusBadge status={s.status} />
                    <span className="badge badge-blue">Relevance: {s.relevance_score}/100</span>
                    <span className="badge badge-slate">Action: {s.recommended_action}</span>
                  </div>
                </div>
              </div>
              <p style={{ margin: "10px 0 6px 0", fontSize: 13.5 }}>{s.canonical_summary}</p>
              <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                <strong>Why ranked here:</strong> {s.relevance_explanation}
              </div>
              {s.missingEvidence.length > 0 && (
                <div style={{ fontSize: 12.5, color: "var(--amber)", marginTop: 6 }}>
                  <strong>Missing commercial validation:</strong> {s.missingEvidence.join(" · ")}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

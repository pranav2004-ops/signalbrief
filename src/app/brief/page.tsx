"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Clock, ExternalLink, Square, Volume2 } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";

interface TickerMetric {
  label: string;
  value: string;
  changePct: string | null;
  up: boolean | null;
}

interface BriefStoryItem {
  storyId: string;
  title: string;
  sources: string[];
  publishedAt: string;
  url: string;
  category: string;
  whatHappened: string;
  whyItMatters: string;
  bullets: string[];
  fullContext: string;
}

interface BriefCategoryGroup {
  name: string;
  items: BriefStoryItem[];
}

interface MorningBriefResponse {
  organizationName: string;
  date: string;
  readTimeMinutes: number;
  ticker: TickerMetric[];
  top3: BriefStoryItem[];
  categories: BriefCategoryGroup[];
}

function formatBriefDate(dateStr: string): string {
  if (!dateStr) return "";
  const parsed = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export default function MorningBriefPage() {
  const { orgId, refreshTick } = useSignalBrief();
  const [data, setData] = useState<MorningBriefResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>("All");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/briefings?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d: MorningBriefResponse) => setData(d))
      .finally(() => setLoading(false));
  }, [orgId, refreshTick]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function toggleAudioBrief() {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !data) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    const lines: string[] = [
      `Morning Brief for ${data.organizationName}, ${formatBriefDate(data.date)}.`,
      "Top three must-knows.",
      ...data.top3.map(
        (item, idx) =>
          `Story ${idx + 1}: ${item.title}. ${item.whatHappened} ${item.whyItMatters}`,
      ),
    ];

    for (const cat of data.categories) {
      lines.push(`${cat.name}.`);
      for (const item of cat.items.slice(0, 4)) {
        lines.push(`${item.title}. ${item.whatHappened}`);
      }
    }

    const utterance = new SpeechSynthesisUtterance(lines.join(" "));
    utterance.rate = 1.02;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  }

  function toggleExpand(storyId: string) {
    setExpandedIds((prev) => ({ ...prev, [storyId]: !prev[storyId] }));
  }

  const visibleCategories =
    data?.categories.filter((c) => activeTab === "All" || c.name === activeTab) ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 980 }}>
      {/* Header & Quick Pulse Bar */}
      <header className="card" style={{ padding: "18px 20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h1 className="page-title" style={{ marginBottom: 4 }}>
              Morning Brief
            </h1>
            <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12, fontSize: 13, color: "var(--ink-muted)" }}>
              <span>{data ? `${formatBriefDate(data.date)} · ${data.organizationName}` : "Loading date..."}</span>
              {data && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 600, color: "var(--ink)" }}>
                  <Clock size={13} /> {data.readTimeMinutes} min read
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            className={`btn btn-sm ${speaking ? "btn-amber" : "btn-primary"}`}
            onClick={toggleAudioBrief}
            disabled={!data || (data.top3.length === 0 && data.categories.length === 0)}
          >
            {speaking ? (
              <>
                <Square size={13} /> Stop Audio Brief
              </>
            ) : (
              <>
                <Volume2 size={14} /> Audio Brief
              </>
            )}
          </button>
        </div>
      </header>

      {loading ? (
        <section className="card">
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>Preparing your 3-minute brief...</p>
        </section>
      ) : !data || (data.top3.length === 0 && data.categories.length === 0) ? (
        <section className="card">
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>
            No stories were recorded for yesterday yet.
          </p>
        </section>
      ) : (
        <>
          {/* The "Top 3 Must-Knows" (Executive Summary) */}
          <section className="card" style={{ padding: "18px 20px" }}>
            <h2 className="section-title" style={{ marginBottom: 14, letterSpacing: "0.02em", textTransform: "uppercase", fontSize: 12.5, color: "var(--ink-muted)" }}>
              Top 3 Must-Knows
            </h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {data.top3.map((item, idx) => (
                <article
                  key={item.storyId}
                  style={{
                    paddingBottom: idx < data.top3.length - 1 ? 16 : 0,
                    borderBottom: idx < data.top3.length - 1 ? "1px solid var(--border)" : "none",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <Link
                      href={`/stories/${item.storyId}`}
                      style={{ fontSize: 16, fontWeight: 700, color: "var(--ink)", textDecoration: "none", lineHeight: 1.35 }}
                    >
                      {idx + 1}. {item.title}
                    </Link>
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        title="Open original publisher"
                        style={{ color: "var(--ink-muted)", flexShrink: 0, marginTop: 2 }}
                      >
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                  <div style={{ marginTop: 8, fontSize: 13.5, lineHeight: 1.6, display: "flex", flexDirection: "column", gap: 4 }}>
                    <div>
                      <strong>What happened:</strong> {item.whatHappened}
                    </div>
                    <div style={{ color: "var(--ink-soft)" }}>
                      <strong>Why it matters for business:</strong> {item.whyItMatters}
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                    {item.sources.map((src) => (
                      <span key={src} className="badge badge-slate">
                        {src}
                      </span>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Topic-Clustered Categories (Fixed & Finite) */}
          {data.categories.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {["All", ...data.categories.map((c) => c.name)].map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    className={`btn btn-sm ${activeTab === tab ? "btn-primary" : ""}`}
                    onClick={() => setActiveTab(tab)}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              {visibleCategories.map((cat) => (
                <section key={cat.name} className="card" style={{ padding: "18px 20px" }}>
                  <h2
                    className="section-title"
                    style={{
                      marginBottom: 12,
                      letterSpacing: "0.02em",
                      textTransform: "uppercase",
                      fontSize: 12.5,
                      color: "var(--ink-muted)",
                    }}
                  >
                    {cat.name}
                  </h2>

                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {cat.items.map((item) => {
                      const isExpanded = Boolean(expandedIds[item.storyId]);
                      return (
                        <article
                          key={item.storyId}
                          className="card-subtle"
                          style={{ padding: 14, cursor: "pointer" }}
                          onClick={() => toggleExpand(item.storyId)}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                            <strong style={{ fontSize: 14.5, lineHeight: 1.4, color: "var(--ink)" }}>
                              {item.title}
                            </strong>
                            <span style={{ color: "var(--ink-muted)", flexShrink: 0, marginTop: 2 }}>
                              {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </span>
                          </div>

                          <ul style={{ margin: "8px 0 8px 18px", padding: 0, fontSize: 13, lineHeight: 1.55, color: "var(--ink-soft)" }}>
                            {item.bullets.map((b, i) => (
                              <li key={i} style={{ marginBottom: 3 }}>
                                {b}
                              </li>
                            ))}
                          </ul>

                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                            {item.sources.map((src) => (
                              <span key={src} className="badge badge-slate">
                                {src}
                              </span>
                            ))}
                          </div>

                          {isExpanded && (
                            <div
                              style={{
                                marginTop: 12,
                                paddingTop: 12,
                                borderTop: "1px solid var(--border)",
                                fontSize: 13.5,
                                lineHeight: 1.6,
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <p style={{ margin: "0 0 10px 0", color: "var(--ink)" }}>{item.fullContext}</p>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", fontSize: 12.5 }}>
                                <Link href={`/stories/${item.storyId}`} className="btn btn-sm">
                                  Open Story Briefing
                                </Link>
                                {item.url && (
                                  <a
                                    href={item.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                                  >
                                    Read original article <ExternalLink size={12} />
                                  </a>
                                )}
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

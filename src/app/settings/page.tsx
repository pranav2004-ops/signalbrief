"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, CheckCircle2, Plus, RefreshCw, X } from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";
import { formatIst } from "@/components/Badges";

interface OutboxItem {
  id: string;
  channel: string;
  recipient: string;
  subject: string;
  body: string;
  status: string;
  created_at: string;
}

type SettingsSection =
  | "profile"
  | "industry"
  | "entities"
  | "scoring"
  | "approvals"
  | "advanced";

interface WeightMeta {
  key: keyof WeightsState;
  label: string;
  description: string;
}

interface WeightsState {
  business_relevance: number;
  financial_impact: number;
  urgency: number;
  strategic_significance: number;
  safety_compliance: number;
  novelty: number;
}

const WEIGHT_META: readonly WeightMeta[] = [
  {
    key: "business_relevance",
    label: "Business Relevance",
    description: "How closely the signal affects your core operations and product lines.",
  },
  {
    key: "financial_impact",
    label: "Financial Impact",
    description: "Expected effect on cell BOM costs, revenue, or gross margins.",
  },
  {
    key: "urgency",
    label: "Urgency",
    description: "How soon procurement, engineering, or leadership must respond.",
  },
  {
    key: "strategic_significance",
    label: "Strategic Significance",
    description: "Long-term impact on supplier concentration, OEM share, or roadmap.",
  },
  {
    key: "safety_compliance",
    label: "Safety & Compliance",
    description: "Exposure to thermal defects, recalls, or BIS / AIS-156 mandates.",
  },
  {
    key: "novelty",
    label: "Novelty",
    description: "Whether the signal introduces new facts versus repeating known news.",
  },
];

interface ProfileSnapshot {
  name: string;
  procurement: string;
  suppliers: string[];
  competitors: string[];
  ignored: string[];
  weights: WeightsState;
}

function TagChipEditor({
  title,
  subtitle,
  items,
  placeholder,
  onChange,
}: {
  title: string;
  subtitle: string;
  items: string[];
  placeholder: string;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function addTag() {
    const clean = draft.trim();
    if (!clean) return;
    if (!items.some((i) => i.toLowerCase() === clean.toLowerCase())) {
      onChange([...items, clean]);
    }
    setDraft("");
  }

  return (
    <div className="card" style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <h3 className="section-title" style={{ margin: 0, fontSize: 14.5 }}>{title}</h3>
        <p style={{ margin: "2px 0 0 0", fontSize: 12.5, color: "var(--ink-muted)" }}>{subtitle}</p>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {items.length === 0 ? (
          <span style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>None configured</span>
        ) : (
          items.map((item) => (
            <span key={item} className="chip">
              <span>{item}</span>
              <button
                type="button"
                className="chip-remove"
                aria-label={`Remove ${item}`}
                onClick={() => onChange(items.filter((x) => x !== item))}
              >
                <X size={13} />
              </button>
            </span>
          ))
        )}
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 2 }}>
        <input
          className="input"
          style={{ padding: "6px 10px", fontSize: 13 }}
          placeholder={placeholder}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addTag();
            }
          }}
        />
        <button type="button" className="btn btn-sm" onClick={addTag}>
          <Plus size={14} /> Add
        </button>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const { orgId, setOrgId, organizations, activeOrg, llmMode, refreshTick, triggerRefresh, loadDemo, loadingDemo } =
    useSignalBrief();

  const [activeSection, setActiveSection] = useState<SettingsSection>("profile");
  const [name, setName] = useState("");
  const [procurement, setProcurement] = useState("");
  const [suppliersList, setSuppliersList] = useState<string[]>([]);
  const [competitorsList, setCompetitorsList] = useState<string[]>([]);
  const [ignoredList, setIgnoredList] = useState<string[]>([]);
  const [weights, setWeights] = useState<WeightsState>({
    business_relevance: 25,
    financial_impact: 20,
    urgency: 15,
    strategic_significance: 15,
    safety_compliance: 15,
    novelty: 10,
  });
  const [savedSnapshot, setSavedSnapshot] = useState<ProfileSnapshot | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [signalsCount, setSignalsCount] = useState<number>(0);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch(`/api/profile?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.org) {
          const snap: ProfileSnapshot = {
            name: d.org.name ?? "",
            procurement: d.org.procurement_profile ?? "",
            suppliers: JSON.parse(d.org.suppliers_json || "[]") as string[],
            competitors: JSON.parse(d.org.competitors_json || "[]") as string[],
            ignored: JSON.parse(d.org.ignored_topics_json || "[]") as string[],
            weights: JSON.parse(d.org.relevance_weights_json),
          };
          setName(snap.name);
          setProcurement(snap.procurement);
          setSuppliersList(snap.suppliers);
          setCompetitorsList(snap.competitors);
          setIgnoredList(snap.ignored);
          setWeights(snap.weights);
          setSavedSnapshot(snap);
        }
      });

    fetch(`/api/outbox?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => setOutbox(d.items ?? []));

    fetch(`/api/dashboard?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => setSignalsCount(d.counts?.stories ?? 0));
  }, [orgId, refreshTick]);

  const totalWeight = useMemo(
    () =>
      Object.values(weights).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0),
    [weights],
  );

  const isDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    const current: ProfileSnapshot = {
      name,
      procurement,
      suppliers: suppliersList,
      competitors: competitorsList,
      ignored: ignoredList,
      weights,
    };
    return JSON.stringify(current) !== JSON.stringify(savedSnapshot);
  }, [name, procurement, suppliersList, competitorsList, ignoredList, weights, savedSnapshot]);

  const pendingApprovals = useMemo(
    () => outbox.filter((item) => item.status === "pending_approval"),
    [outbox],
  );

  function discardChanges() {
    if (!savedSnapshot) return;
    setName(savedSnapshot.name);
    setProcurement(savedSnapshot.procurement);
    setSuppliersList(savedSnapshot.suppliers);
    setCompetitorsList(savedSnapshot.competitors);
    setIgnoredList(savedSnapshot.ignored);
    setWeights(savedSnapshot.weights);
  }

  async function saveChanges() {
    if (totalWeight !== 100) return;
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: orgId,
          name,
          procurement_profile: procurement,
          suppliers: suppliersList,
          competitors: competitorsList,
          ignored_topics: ignoredList,
          weights,
        }),
      });
      if (res.ok) {
        setSavedSnapshot({
          name,
          procurement,
          suppliers: suppliersList,
          competitors: competitorsList,
          ignored: ignoredList,
          weights,
        });
        setSaveMsg("Settings saved.");
        setTimeout(() => setSaveMsg(null), 3000);
        triggerRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function decideOutbox(outboxId: string, action: "approve" | "reject") {
    await fetch("/api/outbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, outboxId }),
    });
    triggerRefresh();
  }

  const navItems: Array<{ id: SettingsSection; label: string; badge?: number }> = [
    { id: "profile", label: "Profile" },
    { id: "industry", label: "Industry Configuration" },
    { id: "entities", label: "Competitors & Suppliers" },
    { id: "scoring", label: "Scoring Model" },
    { id: "approvals", label: "Approvals & Notifications", badge: pendingApprovals.length },
    { id: "advanced", label: "Advanced" },
  ];

  const isEv = (activeOrg?.industry ?? "").toLowerCase().includes("battery");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Manage monitoring rules, company context, and intelligence scoring.</p>
        </div>
      </div>

      {saveMsg && <div className="alert-banner alert-blue">{saveMsg}</div>}

      {/* Top Active Profile Summary Card */}
      <section className="card" style={{ padding: "16px 20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 10,
                background: "var(--accent-soft)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 20,
              }}
            >
              {isEv ? "🔋" : "🚚"}
            </div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--ink-muted)" }}>
                Active Profile
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: "var(--ink)" }}>
                {name || activeOrg?.name || "VoltPack Systems Pvt. Ltd."}
              </div>
              <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                {activeOrg?.industry ?? "EV Battery Pack Manufacturing"}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 11, color: "var(--ink-muted)", fontWeight: 600 }}>Competitors</div>
              <div className="mono" style={{ fontSize: 17, fontWeight: 700 }}>{competitorsList.length}</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: "var(--ink-muted)", fontWeight: 600 }}>Suppliers</div>
              <div className="mono" style={{ fontSize: 17, fontWeight: 700 }}>{suppliersList.length}</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: "var(--ink-muted)", fontWeight: 600 }}>Tracked Signals</div>
              <div className="mono" style={{ fontSize: 17, fontWeight: 700 }}>{signalsCount}</div>
            </div>
          </div>
        </div>
      </section>

      <div className="settings-layout">
        {/* Left Settings Navigation */}
        <nav className="settings-nav" aria-label="Settings sections">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`settings-nav-btn${activeSection === item.id ? " active" : ""}`}
              onClick={() => setActiveSection(item.id)}
            >
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="badge badge-amber">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        {/* Right Content Area */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {activeSection === "profile" && (
            <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <h2 className="section-title" style={{ margin: 0 }}>Company Overview</h2>
                <p style={{ margin: "2px 0 0 0", fontSize: 12.5, color: "var(--ink-muted)" }}>
                  Read-only organization profile used to tailor story relevance and impact analysis.
                </p>
              </div>
              <div className="card-subtle" style={{ padding: "12px 14px" }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--ink-muted)" }}>Company Name</div>
                <div style={{ fontSize: 14, fontWeight: 700, marginTop: 4 }}>{name || "—"}</div>
              </div>
              <div className="card-subtle" style={{ padding: "12px 14px" }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--ink-muted)" }}>
                  Procurement Profile
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.55, marginTop: 4, color: "var(--ink-soft)" }}>
                  {procurement || "—"}
                </div>
              </div>
            </section>
          )}

          {activeSection === "industry" && (
            <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <h2 className="section-title" style={{ margin: 0 }}>Industry Configuration</h2>
                <p style={{ margin: "2px 0 0 0", fontSize: 12.5, color: "var(--ink-muted)" }}>
                  Switch the active industry lens for news tracking and relevance scoring.
                </p>
              </div>
              <div className="grid-2">
                {organizations.map((o) => {
                  const selected = o.id === orgId;
                  const icon = o.industry.toLowerCase().includes("battery") ? "🔋" : "🚚";
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setOrgId(o.id)}
                      style={{
                        textAlign: "left",
                        padding: "16px 18px",
                        borderRadius: 12,
                        border: selected ? "2px solid var(--accent)" : "1px solid var(--border)",
                        background: selected ? "var(--accent-soft)" : "var(--surface)",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
                        <span style={{ fontSize: 22 }}>{icon}</span>
                        {selected && <span className="badge badge-blue">Active</span>}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 14.5, color: "var(--ink)" }}>{o.industry}</div>
                      <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>{o.name}</div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {activeSection === "entities" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <TagChipEditor
                title="Suppliers"
                subtitle="Tracked vendors and upstream component partners."
                items={suppliersList}
                placeholder="Add supplier (e.g. Voltara Cells)"
                onChange={setSuppliersList}
              />
              <TagChipEditor
                title="Competitors"
                subtitle="Competing OEMs and technology rivals to monitor."
                items={competitorsList}
                placeholder="Add competitor (e.g. ApexCell Packs)"
                onChange={setCompetitorsList}
              />
              <TagChipEditor
                title="Ignored Topics"
                subtitle="Out-of-scope subjects automatically filtered out."
                items={ignoredList}
                placeholder="Add ignored topic"
                onChange={setIgnoredList}
              />
            </div>
          )}

          {activeSection === "scoring" && (
            <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div>
                  <h2 className="section-title" style={{ margin: 0 }}>Signal Scoring Model</h2>
                  <p style={{ margin: "2px 0 0 0", fontSize: 12.5, color: "var(--ink-muted)" }}>
                    Configure how SignalBrief weights each factor when ranking stories.
                  </p>
                </div>
                <span className={`badge ${totalWeight === 100 ? "badge-green" : "badge-red"}`} style={{ fontSize: 12.5 }}>
                  Total Weight = {totalWeight}/100 {totalWeight === 100 ? "✅" : "(must equal 100)"}
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {WEIGHT_META.map((meta) => {
                  const val = weights[meta.key] ?? 0;
                  return (
                    <div key={meta.key} className="card-subtle" style={{ padding: "12px 14px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                            {meta.label} <span className="mono" style={{ color: "var(--accent)" }}>({val}%)</span>
                          </div>
                          <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>{meta.description}</div>
                        </div>
                        <input
                          className="input mono"
                          style={{ width: 72, textAlign: "center", padding: "5px 8px" }}
                          type="number"
                          min={0}
                          max={100}
                          value={val}
                          onChange={(e) =>
                            setWeights((prev) => ({
                              ...prev,
                              [meta.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                            }))
                          }
                        />
                      </div>
                      <div style={{ height: 7, background: "#e2e8f0", borderRadius: 999, overflow: "hidden", marginTop: 8 }}>
                        <div
                          style={{
                            width: `${Math.min(100, val * 2)}%`,
                            height: "100%",
                            background: "var(--accent)",
                            borderRadius: 999,
                            transition: "width 0.15s",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {activeSection === "approvals" && (
            <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: pendingApprovals.length > 0 ? "#d97706" : "#16a34a" }} />
                  <h2 className="section-title" style={{ margin: 0 }}>Approval Queue</h2>
                </div>
                <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                  Last checked: {formatIst(new Date().toISOString())}
                </span>
              </div>

              {outbox.length === 0 ? (
                <div className="card-subtle" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <CheckCircle2 size={18} color="var(--green)" />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>No pending approvals</div>
                    <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                      External Slack, email, and executive digest drafts will appear here for sign-off before sending.
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {outbox.map((item) => (
                    <div key={item.id} className="card-subtle" style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{item.subject}</div>
                        <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                          Channel: {item.channel} · Recipient: {item.recipient} ·{" "}
                          <span className="badge badge-slate">{item.status}</span>
                        </div>
                        <div style={{ fontSize: 12.5, marginTop: 4 }}>{item.body}</div>
                        <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>{formatIst(item.created_at)}</div>
                      </div>
                      {item.status === "pending_approval" && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => void decideOutbox(item.id, "approve")}>
                            <Check size={14} /> Approve
                          </button>
                          <button type="button" className="btn btn-sm" onClick={() => void decideOutbox(item.id, "reject")}>
                            <X size={14} /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeSection === "advanced" && (
            <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 className="section-title" style={{ margin: 0 }}>Runtime &amp; Developer Controls</h2>
              <div className="card-subtle" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
                <span>Agent Framework</span>
                <span className="mono" style={{ fontWeight: 600 }}>Vercel eve</span>
              </div>
              <div className="card-subtle" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
                <span>LLM Synthesis Mode</span>
                <span className="badge badge-slate">{llmMode === "openrouter" ? "OpenRouter Live" : "Local Deterministic"}</span>
              </div>
              <div style={{ paddingTop: 6 }}>
                <button type="button" className="btn btn-amber btn-sm" disabled={loadingDemo} onClick={() => void loadDemo(true)}>
                  <RefreshCw size={14} /> {loadingDemo ? "Resetting..." : "Reset Demo Workspace"}
                </button>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Unsaved Changes Sticky Footer */}
      {isDirty && (
        <div className="sticky-save-bar" role="status">
          <div style={{ fontSize: 13.5, fontWeight: 600 }}>
            Unsaved changes
            {totalWeight !== 100 && (
              <span style={{ color: "#fca5a5", marginLeft: 10, fontWeight: 500 }}>
                (Scoring weights must total 100 — currently {totalWeight})
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={discardChanges}>
              Discard
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saving || totalWeight !== 100}
              onClick={() => void saveChanges()}
            >
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

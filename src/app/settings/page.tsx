"use client";

import React, { useEffect, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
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

export default function SettingsPage() {
  const { orgId, setOrgId, organizations, refreshTick, triggerRefresh, loadDemo, loadingDemo } = useSignalBrief();
  const [name, setName] = useState("");
  const [procurement, setProcurement] = useState("");
  const [suppliers, setSuppliers] = useState("");
  const [competitors, setCompetitors] = useState("");
  const [ignored, setIgnored] = useState("");
  const [weights, setWeights] = useState({
    business_relevance: 25,
    financial_impact: 20,
    urgency: 15,
    strategic_significance: 15,
    safety_compliance: 15,
    novelty: 10,
  });
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/profile?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.org) {
          setName(d.org.name);
          setProcurement(d.org.procurement_profile);
          setSuppliers((JSON.parse(d.org.suppliers_json || "[]") as string[]).join(", "));
          setCompetitors((JSON.parse(d.org.competitors_json || "[]") as string[]).join(", "));
          setIgnored((JSON.parse(d.org.ignored_topics_json || "[]") as string[]).join(", "));
          setWeights(JSON.parse(d.org.relevance_weights_json));
        }
      });
    fetch(`/api/outbox?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((d) => setOutbox(d.items ?? []));
  }, [orgId, refreshTick]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationId: orgId,
        name,
        procurement_profile: procurement,
        suppliers: suppliers.split(",").map((s) => s.trim()).filter(Boolean),
        competitors: competitors.split(",").map((s) => s.trim()).filter(Boolean),
        ignored_topics: ignored.split(",").map((s) => s.trim()).filter(Boolean),
        weights,
      }),
    });
    if (res.ok) {
      setSaveMsg("Company profile and relevance weights saved.");
      triggerRefresh();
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings, Company Profile & Approvals</h1>
          <p className="page-subtitle">
            Switch between industry profiles (EV Battery vs Cold-Chain Logistics), tune relevance weights, and approve external drafts.
          </p>
        </div>
        <button type="button" className="btn btn-amber btn-sm" disabled={loadingDemo} onClick={() => void loadDemo(true)}>
          <RefreshCw size={14} /> Reset Demo Workspace
        </button>
      </div>

      {saveMsg && <div className="alert-banner alert-blue">{saveMsg}</div>}

      <section className="card">
        <h2 className="section-title">Active Industry Profile</h2>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {organizations.map((o) => (
            <button
              key={o.id}
              type="button"
              className={`btn btn-sm ${o.id === orgId ? "btn-primary" : ""}`}
              onClick={() => setOrgId(o.id)}
            >
              {o.name} ({o.industry})
            </button>
          ))}
        </div>
      </section>

      <form onSubmit={saveProfile} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 className="section-title" style={{ margin: 0 }}>Organization Context & 100-Point Relevance Weights</h2>
        <label style={{ fontSize: 12.5, fontWeight: 600 }}>
          Company Name
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label style={{ fontSize: 12.5, fontWeight: 600 }}>
          Procurement Profile (used for order-volume tier matching, e.g. &lt;1 MWh vs &gt;= 5 MWh)
          <textarea className="textarea" rows={2} value={procurement} onChange={(e) => setProcurement(e.target.value)} />
        </label>
        <div className="grid-3">
          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Monitored Suppliers (comma-separated)
            <input className="input" value={suppliers} onChange={(e) => setSuppliers(e.target.value)} />
          </label>
          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Competitors (comma-separated)
            <input className="input" value={competitors} onChange={(e) => setCompetitors(e.target.value)} />
          </label>
          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Ignored Topics (comma-separated)
            <input className="input" value={ignored} onChange={(e) => setIgnored(e.target.value)} />
          </label>
        </div>

        <div className="grid-3">
          {Object.entries(weights).map(([k, val]) => (
            <label key={k} style={{ fontSize: 12.5, fontWeight: 600 }}>
              {k.replace(/_/g, " ")} ({val})
              <input
                className="input"
                type="number"
                min={0}
                max={100}
                value={val}
                onChange={(e) => setWeights((prev) => ({ ...prev, [k]: Number(e.target.value) }))}
              />
            </label>
          ))}
        </div>

        <div>
          <button type="submit" className="btn btn-primary btn-sm">Save Profile & Weights</button>
        </div>
      </form>

      <section className="card">
        <h2 className="section-title">Notification & External Share Approval Queue</h2>
        {outbox.length === 0 ? (
          <p style={{ fontSize: 13, color: "var(--ink-muted)" }}>No queued drafts or correction alerts yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {outbox.map((item) => (
              <div key={item.id} className="card-subtle" style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>{item.subject}</div>
                  <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                    Channel: {item.channel} · Recipient: {item.recipient} · Status:{" "}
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
    </div>
  );
}

"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Building2,
  Eye,
  Layers,
  Menu,
  MessageSquare,
  Newspaper,
  Radio,
  RefreshCw,
  Scale,
  Settings,
  X,
  Zap,
} from "lucide-react";
import { useSignalBrief } from "@/lib/ui-context";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: Activity },
  { href: "/brief", label: "Morning Brief", icon: Newspaper },
  { href: "/signals", label: "Live Signals", icon: Radio },
  { href: "/stories", label: "Story Intelligence", icon: Layers },
  { href: "/regulations", label: "Regulations", icon: Scale },
  { href: "/competitors", label: "Competitors", icon: Building2 },
  { href: "/watchlist", label: "Watchlist", icon: Eye },
  { href: "/sources", label: "Source Monitor", icon: BookOpen },
  { href: "/ask", label: "Ask SignalBrief", icon: MessageSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const {
    orgId,
    setOrgId,
    organizations,
    activeOrg,
    llmMode,
    correctionCount,
    loadingDemo,
    loadDemo,
    simulateCorrection,
    bannerMessage,
    clearBanner,
  } = useSignalBrief();

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-header">
            <Link href="/" className="brand-title">
              <span className="brand-mark" aria-hidden="true">
                <Radio size={16} />
              </span>
              <span>SignalBrief</span>
            </Link>
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? <X size={16} /> : <Menu size={16} />}
            </button>
          </div>
          <div className="brand-tag">Less noise. Earlier signals.</div>
        </div>

        <div className={`nav-collapse${mobileOpen ? "" : " collapsed"}`} style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1 }}>
          <div>
            <div className="nav-section-label">Workspace</div>
            <nav className="nav-list">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive =
                  item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`nav-link${isActive ? " active" : ""}`}
                    onClick={() => setMobileOpen(false)}
                  >
                    <span className="nav-link-inner">
                      <Icon size={16} />
                      <span>{item.label}</span>
                    </span>
                    {item.href === "/brief" && correctionCount > 0 && (
                      <span className="nav-pill" title={`${correctionCount} active correction(s)`}>
                        {correctionCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="sidebar-footer">
            <div style={{ fontWeight: 700, color: "#f8fafc", marginBottom: 6, fontSize: 11.5, letterSpacing: "0.04em", textTransform: "uppercase" }}>
              Agent Runtime
            </div>
            <div style={{ color: "#94a3b8", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Framework</span>
              <span className="mono" style={{ color: "#e2e8f0" }}>Vercel eve</span>
            </div>
            <div style={{ color: "#94a3b8", display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
              <span>LLM Mode</span>
              <span className={llmMode === "openrouter" ? "badge badge-green" : "badge badge-amber"}>
                {llmMode === "openrouter" ? "OpenRouter Live" : "Scripted Offline Demo"}
              </span>
            </div>
          </div>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="topbar-left">
            <span className="badge badge-amber">ILLUSTRATIVE DEMO</span>
            <label htmlFor="org-switcher" style={{ fontSize: 12.5, color: "var(--ink-muted)", fontWeight: 600 }}>
              Profile:
            </label>
            <select
              id="org-switcher"
              className="select"
              style={{ width: "auto", minWidth: 220, padding: "5px 10px", fontSize: 13, fontWeight: 600 }}
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
            >
              {organizations.length > 0 ? (
                organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))
              ) : (
                <option value="org_voltpack_demo">VoltPack Systems Pvt. Ltd.</option>
              )}
            </select>
            {activeOrg && (
              <span className="badge badge-slate">{activeOrg.industry}</span>
            )}
            {organizations.length > 1 && (
              <button
                type="button"
                className="btn btn-sm"
                title="Compare how SignalBrief scores stories differently for VoltPack EV vs AgriCold Logistics"
                onClick={() => {
                  const other = organizations.find((o) => o.id !== orgId);
                  if (other) setOrgId(other.id);
                }}
              >
                Compare Other Profile
              </button>
            )}
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="btn btn-sm"
              disabled={loadingDemo}
              onClick={() => void loadDemo(false)}
            >
              <RefreshCw size={14} />
              <span>{loadingDemo ? "Working..." : "Load Demo Workspace"}</span>
            </button>
            <button
              type="button"
              className="btn btn-amber btn-sm"
              disabled={loadingDemo}
              onClick={() => void simulateCorrection()}
            >
              <Zap size={14} />
              <span>Simulate 6 PM Correction</span>
            </button>
          </div>
        </header>

        <main className="content">
          {correctionCount > 0 && (
            <div className="alert-banner alert-amber" role="status">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <AlertTriangle size={16} />
                <span>
                  <strong>Correction Alert:</strong> {correctionCount} active story correction(s) recorded. Prior claims and
                  v1 briefings remain preserved in audit history.
                </span>
              </div>
              <Link href="/brief" className="btn btn-sm">
                Inspect Briefing Diff
              </Link>
            </div>
          )}

          {bannerMessage && (
            <div className="alert-banner alert-blue" role="status">
              <span>{bannerMessage}</span>
              <button type="button" className="btn btn-sm" onClick={clearBanner}>
                Dismiss
              </button>
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
}

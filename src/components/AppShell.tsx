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
  Scale,
  Settings,
  X,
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
    llmMode,
    correctionCount,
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

        </div>
      </aside>

      <div className="main-col">
        <header className="topbar" style={{ padding: "7px 24px" }}>
          <div className="topbar-left" style={{ gap: 10 }}>
            <label htmlFor="org-switcher" style={{ fontSize: 12, color: "var(--ink-muted)", fontWeight: 600 }}>
              Profile
            </label>
            <select
              id="org-switcher"
              className="select"
              style={{ width: "auto", minWidth: 210, padding: "4px 10px", fontSize: 13, fontWeight: 600 }}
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
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 11.5,
                fontWeight: 600,
                color: "var(--green)",
                background: "var(--green-soft)",
                padding: "2px 8px",
                borderRadius: 999,
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#16a34a" }} />
              {llmMode === "openrouter" ? "Live" : "Live"}
            </span>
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

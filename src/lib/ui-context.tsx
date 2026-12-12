"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

interface OrgSummary {
  id: string;
  name: string;
  industry: string;
  is_demo_data: number;
}

interface SignalBriefContextValue {
  orgId: string;
  setOrgId: (id: string) => void;
  organizations: OrgSummary[];
  activeOrg: OrgSummary | null;
  llmMode: "openrouter" | "mock";
  llmModel: string;
  correctionCount: number;
  refreshTick: number;
  triggerRefresh: () => void;
  loadingDemo: boolean;
  loadDemo: (reset?: boolean) => Promise<void>;
  simulateCorrection: () => Promise<void>;
  bannerMessage: string | null;
  clearBanner: () => void;
}

const SignalBriefContext = createContext<SignalBriefContextValue | null>(null);

export function SignalBriefProvider({ children }: { children: React.ReactNode }) {
  const [orgId, setOrgIdState] = useState<string>("org_voltpack_demo");
  const [organizations, setOrganizations] = useState<OrgSummary[]>([]);
  const [activeOrg, setActiveOrg] = useState<OrgSummary | null>(null);
  const [llmMode, setLlmMode] = useState<"openrouter" | "mock">("mock");
  const [llmModel, setLlmModel] = useState<string>("deterministic-demo");
  const [correctionCount, setCorrectionCount] = useState<number>(0);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [loadingDemo, setLoadingDemo] = useState<boolean>(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? window.localStorage.getItem("signalbrief.orgId") : null;
    if (saved) setOrgIdState(saved);
  }, []);

  const setOrgId = useCallback((id: string) => {
    setOrgIdState(id);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("signalbrief.orgId", id);
    }
    setRefreshTick((t) => t + 1);
  }, []);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/dashboard?orgId=${encodeURIComponent(orgId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setOrganizations(data.organizations ?? []);
        setActiveOrg(data.org ?? null);
        setLlmMode(data.llmConfig?.mode === "openrouter" ? "openrouter" : "mock");
        setLlmModel(data.llmConfig?.model ?? "deterministic-demo");
        setCorrectionCount(data.counts?.corrections ?? 0);
      })
      .catch(() => {
        // handled by individual views
      });
    return () => {
      active = false;
    };
  }, [orgId, refreshTick]);

  const loadDemo = useCallback(async (reset = false) => {
    setLoadingDemo(true);
    try {
      const res = await fetch("/api/demo/load", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset }),
      });
      const data = await res.json();
      setOrgIdState("org_voltpack_demo");
      if (typeof window !== "undefined") {
        window.localStorage.setItem("signalbrief.orgId", "org_voltpack_demo");
      }
      setBannerMessage(
        data.alreadyLoaded && !reset
          ? `Demo workspace already loaded (${data.storiesCount} stories active).`
          : `Demo workspace loaded: ${data.articlesIngested} illustrative sources processed into ${data.storiesCount} stories.`,
      );
      setRefreshTick((t) => t + 1);
    } finally {
      setLoadingDemo(false);
    }
  }, []);

  const simulateCorrection = useCallback(async () => {
    setLoadingDemo(true);
    try {
      const res = await fetch("/api/demo/correction", { method: "POST" });
      const data = await res.json();
      setBannerMessage(
        data.correctionResult?.applied
          ? `6 PM Correction Applied: ${data.correctionResult.changeSummary}`
          : "6 PM Voltara correction was already applied (idempotent check preserved history).",
      );
      setRefreshTick((t) => t + 1);
    } finally {
      setLoadingDemo(false);
    }
  }, []);

  return (
    <SignalBriefContext.Provider
      value={{
        orgId,
        setOrgId,
        organizations,
        activeOrg,
        llmMode,
        llmModel,
        correctionCount,
        refreshTick,
        triggerRefresh,
        loadingDemo,
        loadDemo,
        simulateCorrection,
        bannerMessage,
        clearBanner: () => setBannerMessage(null),
      }}
    >
      {children}
    </SignalBriefContext.Provider>
  );
}

export function useSignalBrief() {
  const ctx = useContext(SignalBriefContext);
  if (!ctx) throw new Error("useSignalBrief must be used within SignalBriefProvider");
  return ctx;
}

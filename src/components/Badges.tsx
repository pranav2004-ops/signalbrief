"use client";

function formatLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function EvidenceBadge({ label }: { label: string }) {
  const cls =
    label === "High"
      ? "badge badge-green"
      : label === "Moderate"
        ? "badge badge-blue"
        : label === "Disputed"
          ? "badge badge-red"
          : label === "Low"
            ? "badge badge-amber"
            : "badge badge-slate";

  return <span className={cls}>Evidence: {label}</span>;
}

export function StatusBadge({ status, safetyWatch }: { status: string; safetyWatch?: boolean }) {
  if (safetyWatch) {
    return <span className="badge badge-red">Safety Watch</span>;
  }
  const cls =
    status === "corrected"
      ? "badge badge-amber"
      : status === "retracted" || status === "needs_review"
        ? "badge badge-red"
        : status === "active"
          ? "badge badge-blue"
          : "badge badge-slate";
  return <span className={cls}>{formatLabel(status)}</span>;
}

export function ClaimStatusBadge({ status }: { status: string }) {
  const cls =
    status === "confirmed_by_primary_source" || status === "independently_corroborated"
      ? "badge badge-green"
      : status === "corrected"
        ? "badge badge-blue"
        : status === "superseded"
          ? "badge badge-slate"
          : status === "retracted" || status === "disputed"
            ? "badge badge-red"
            : "badge badge-amber";
  return <span className={cls}>{formatLabel(status)}</span>;
}

export function ActionBadge({ action }: { action: string }) {
  const lower = action.toLowerCase();
  const cls =
    lower.includes("escalate") || lower.includes("act")
      ? "badge badge-blue"
      : lower.includes("ask")
        ? "badge badge-amber"
        : "badge badge-slate";
  return <span className={cls}>{formatLabel(action)}</span>;
}

export function formatIst(iso: string | null | undefined): string {
  if (!iso) return "Date unavailable";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d) + " IST";
}

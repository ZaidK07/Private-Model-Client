import type { BadgeTone } from "@/components/ui";
import type { ResearchJobStatus, ResearchLogCategory, ResearchLogLevel } from "@/types/api";

export const JOB_STATUS_META: Record<
  ResearchJobStatus,
  { label: string; tone: BadgeTone; active: boolean }
> = {
  planning: { label: "Planning", tone: "brand", active: true },
  awaiting_approval: { label: "Review Blueprint", tone: "warning", active: false },
  collecting: { label: "Collecting & Filtering", tone: "brand", active: true },
  gap_checking: { label: "Gap Check", tone: "brand", active: true },
  writing: { label: "Writing Report", tone: "brand", active: true },
  completed: { label: "Completed", tone: "success", active: false },
  errored: { label: "Errored", tone: "danger", active: false },
  cancelled: { label: "Cancelled", tone: "neutral", active: false },
};

export const LOG_LEVEL_TONE: Record<ResearchLogLevel, BadgeTone> = {
  info: "brand",
  warning: "warning",
  error: "danger",
};

export const LOG_CATEGORIES: ResearchLogCategory[] = [
  "planning",
  "search",
  "fetch",
  "filter",
  "gap_check",
  "write",
  "llm",
  "retry",
  "error",
  "system",
];

export const PIPELINE_STAGES = [
  { key: "planning", label: "Plan" },
  { key: "awaiting_approval", label: "Blueprint" },
  { key: "collecting", label: "Stage 1+2" },
  { key: "gap_checking", label: "Gap Check" },
  { key: "writing", label: "Final Write" },
  { key: "completed", label: "Done" },
] as const;

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatUsd(val: string | number): string {
  const num = typeof val === "string" ? Number(val) : val;
  if (!Number.isFinite(num) || num === 0) return "$0.00";
  if (num < 0.01) return `$${num.toFixed(4)}`;
  return `$${num.toFixed(2)}`;
}

export function formatRelativeDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

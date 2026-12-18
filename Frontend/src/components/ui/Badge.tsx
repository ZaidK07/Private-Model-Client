import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "brand" | "success" | "warning" | "danger";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]",
  brand: "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-transparent",
  success: "bg-[var(--accent-success-soft)] text-[var(--accent-success)] border-transparent",
  warning: "bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-transparent",
  danger: "bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] border-transparent",
};

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = "neutral", children, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

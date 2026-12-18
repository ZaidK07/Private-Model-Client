import type { ReactNode } from "react";

export type ChipTone = "neutral" | "mint" | "brand";

const CHIP_TONES: Record<ChipTone, string> = {
  neutral:
    "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]",
  mint:
    "border-[var(--accent-green)]/25 bg-[var(--accent-mint-bg)] text-[var(--text-heading)] hover:bg-[var(--accent-mint-hover)]",
  brand:
    "border-[var(--brand-primary)]/25 bg-[var(--brand-soft)] text-[var(--brand-primary)]",
};

export function Chip({
  tone = "neutral",
  leading,
  label,
  trailing,
  className = "",
}: {
  tone?: ChipTone;
  leading?: ReactNode;
  label: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${CHIP_TONES[tone]} ${className}`}
    >
      {leading}
      <span className="max-w-44 truncate">{label}</span>
      {trailing}
    </span>
  );
}

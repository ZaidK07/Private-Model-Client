import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

export interface CollapsibleProps {
  header: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  tone?: "surface" | "subtle" | "inline";
  className?: string;
}

export function Collapsible({
  header,
  trailing,
  children,
  defaultOpen = false,
  tone = "surface",
  className = "",
}: CollapsibleProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={`overflow-hidden rounded-xl border border-[var(--border-subtle)] ${
        tone === "subtle"
          ? "bg-[var(--bg-subtle)]/75"
          : tone === "inline"
            ? "bg-[var(--bg-surface)]/80"
            : "bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]"
      } ${className}`}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]/60 cursor-pointer ${
          tone === "inline" ? "px-3 py-1.5" : "px-3.5 py-2"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">{header}</div>
        <div className="flex items-center gap-2 shrink-0 text-[var(--text-muted)]">
          {trailing}
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </div>
      </button>
      {open && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5">
          {children}
        </div>
      )}
    </div>
  );
}

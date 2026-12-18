import { useState } from "react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";

export function ThinkingBlock({
  content,
  streaming = false,
}: {
  content: string;
  streaming?: boolean;
}) {
  const [open, setOpen] = useState(streaming);
  if (!content.trim()) return null;

  return (
    <div className="mb-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className={`h-3.5 w-3.5 text-[var(--brand-primary)] ${streaming ? "animate-pulse" : ""}`} />
          {streaming ? "Reasoning..." : "Thought process"}
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>
      {open && (
        <div className="border-t border-[var(--border-subtle)] px-3 py-2.5 text-xs whitespace-pre-wrap text-[var(--text-muted)] leading-relaxed">
          {content}
        </div>
      )}
    </div>
  );
}

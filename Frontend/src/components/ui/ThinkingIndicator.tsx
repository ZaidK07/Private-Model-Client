import { Sparkles } from "lucide-react";

export interface ThinkingIndicatorProps {
  /** Concise status phrase shown next to the animated dot wave. */
  label?: string;
  /** Whether to show subtle placeholder shimmer bars underneath while waiting for text. */
  showLines?: boolean;
  /** Compact inline pill variant (for active reasoning/tool status) vs editorial block. */
  compact?: boolean;
}

/**
 * Animated thinking & silent-step indicator using gradient-sweep typography,
 * rhythmic cobalt-to-green dot wave, and soft content shimmer bars.
 */
export function ThinkingIndicator({
  label = "Thinking",
  showLines = true,
  compact = false,
}: ThinkingIndicatorProps) {
  if (compact) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium">
        <Sparkles className="h-3 w-3 text-[var(--brand-primary)] animate-pulse" />
        <span className="pmc-thinking-text">{label}</span>
        <span className="inline-flex items-center gap-0.5 pt-0.5" aria-hidden="true">
          <span
            className="pmc-thinking-dot h-1 w-1 rounded-full bg-[var(--brand-primary)]"
            style={{ animationDelay: "0ms" }}
          />
          <span
            className="pmc-thinking-dot h-1 w-1 rounded-full bg-[var(--brand-primary)]"
            style={{ animationDelay: "160ms" }}
          />
          <span
            className="pmc-thinking-dot h-1 w-1 rounded-full bg-[var(--accent-green)]"
            style={{ animationDelay: "320ms" }}
          />
        </span>
      </span>
    );
  }

  return (
    <div className="space-y-2.5 py-0.5" role="status" aria-live="polite">
      <div className="inline-flex items-center gap-2 text-[13px] font-medium">
        <Sparkles className="h-3.5 w-3.5 text-[var(--brand-primary)] animate-pulse" />
        <span className="pmc-thinking-text">{label}</span>
        <span className="inline-flex items-center gap-1 pt-0.5" aria-hidden="true">
          <span
            className="pmc-thinking-dot h-1.5 w-1.5 rounded-full bg-[var(--brand-primary)]"
            style={{ animationDelay: "0ms" }}
          />
          <span
            className="pmc-thinking-dot h-1.5 w-1.5 rounded-full bg-[var(--brand-primary)]"
            style={{ animationDelay: "160ms" }}
          />
          <span
            className="pmc-thinking-dot h-1.5 w-1.5 rounded-full bg-[var(--accent-green)]"
            style={{ animationDelay: "320ms" }}
          />
        </span>
      </div>

      {showLines && (
        <div className="space-y-2 max-w-md">
          <div className="pmc-shimmer h-2.5 w-64 rounded-full opacity-75" />
          <div className="pmc-shimmer h-2.5 w-44 rounded-full opacity-55" />
        </div>
      )}
    </div>
  );
}

import { Sparkles } from "lucide-react";
import { Collapsible } from "@/components/ui";

export function ThinkingBlock({
  content,
  streaming = false,
}: {
  content: string;
  streaming?: boolean;
}) {
  if (!content.trim()) return null;

  return (
    <Collapsible
      tone="subtle"
      defaultOpen={streaming}
      className="mb-3"
      header={
        <span className="inline-flex items-center gap-2 font-medium text-[var(--text-secondary)]">
          <Sparkles
            className={`h-3.5 w-3.5 text-[var(--brand-primary)] ${streaming ? "animate-pulse" : ""}`}
          />
          {streaming ? "Reasoning in progress..." : "Thought process"}
        </span>
      }
    >
      <div className="text-xs whitespace-pre-wrap text-[var(--text-muted)] leading-relaxed">
        {content}
      </div>
    </Collapsible>
  );
}

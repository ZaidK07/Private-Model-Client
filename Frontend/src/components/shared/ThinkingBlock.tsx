import { useState } from "react";
import { Info, Sparkles } from "lucide-react";
import { IconButton, Modal, ThinkingIndicator } from "@/components/ui";

export function ThinkingBlock({
  content,
  streaming = false,
}: {
  content: string;
  streaming?: boolean;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  if (!content.trim()) return null;

  return (
    <>
      <div
        className={`inline-flex items-center gap-1.5 rounded-full border pl-2.5 pr-1 py-0.5 text-[11.5px] transition-colors ${
          streaming
            ? "border-[var(--brand-primary)]/30 bg-[var(--brand-soft)]/45 text-[var(--text-heading)]"
            : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 text-[var(--text-secondary)]"
        }`}
      >
        {streaming ? (
          <ThinkingIndicator compact label="Thinking" showLines={false} />
        ) : (
          <>
            <Sparkles className="h-3 w-3 text-[var(--brand-primary)]" />
            <span className="font-medium text-[var(--text-heading)]">Thought process</span>
          </>
        )}
        <IconButton
          label="View model reasoning"
          size="sm"
          variant="ghost"
          className="!h-5 !w-5 !rounded-full text-[var(--text-placeholder)] hover:text-[var(--brand-primary)]"
          icon={<Info className="h-3 w-3" />}
          onClick={() => setDetailsOpen(true)}
        />
      </div>

      <Modal
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        title="Thought Process"
        description={streaming ? "Live reasoning stream" : "Internal model reasoning summary"}
        maxWidthClass="max-w-xl"
      >
        <div className="max-h-96 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
          {content}
        </div>
      </Modal>
    </>
  );
}

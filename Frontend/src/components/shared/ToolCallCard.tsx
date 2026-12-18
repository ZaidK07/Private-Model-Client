import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, ShieldAlert, Wrench, XCircle } from "lucide-react";
import { Badge } from "@/components/ui";
import type { ToolCallRecord } from "@/types/api";

export function ToolCallCard({ tool }: { tool: ToolCallRecord }) {
  const [open, setOpen] = useState(false);

  const statusBadge = (() => {
    if (tool.status === "running") {
      return (
        <Badge tone="brand">
          <Loader2 className="h-3 w-3 animate-spin" />
          Running
        </Badge>
      );
    }
    if (tool.status === "completed") {
      return (
        <Badge tone="success">
          <CheckCircle2 className="h-3 w-3" />
          Done{tool.duration_ms ? ` · ${tool.duration_ms}ms` : ""}
        </Badge>
      );
    }
    if (tool.status === "approval_required") {
      return (
        <Badge tone="warning">
          <ShieldAlert className="h-3 w-3" />
          Approval needed
        </Badge>
      );
    }
    return (
      <Badge tone="danger">
        <XCircle className="h-3 w-3" />
        {tool.status === "denied" ? "Denied" : "Error"}
      </Badge>
    );
  })();

  return (
    <div className="my-1.5 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-subtle)]/50 cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Wrench className="h-3.5 w-3.5 text-[var(--brand-primary)] shrink-0" />
          <span className="font-mono font-semibold text-[var(--text-primary)] truncate">
            {tool.name}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {statusBadge}
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </div>
      </button>
      {open && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 space-y-2 text-xs">
          <div>
            <p className="mb-1 font-semibold text-[var(--text-muted)]">Arguments</p>
            <pre className="overflow-x-auto rounded-lg bg-[var(--bg-surface)] p-2 font-mono text-[11px] border border-[var(--border-subtle)]">
              {JSON.stringify(tool.args, null, 2)}
            </pre>
          </div>
          {tool.output !== undefined && (
            <div>
              <p className="mb-1 font-semibold text-[var(--text-muted)]">Output</p>
              <pre className="max-h-60 overflow-auto rounded-lg bg-[var(--bg-surface)] p-2 font-mono text-[11px] border border-[var(--border-subtle)] whitespace-pre-wrap">
                {tool.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

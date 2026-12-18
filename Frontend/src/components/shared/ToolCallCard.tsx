import { CheckCircle2, Loader2, ShieldAlert, Wrench, XCircle } from "lucide-react";
import { Badge, Collapsible } from "@/components/ui";
import type { ToolCallRecord } from "@/types/api";

export function ToolCallCard({ tool }: { tool: ToolCallRecord }) {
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
    <Collapsible
      className="my-2"
      header={
        <>
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--brand-soft)] text-[var(--brand-primary)]">
            <Wrench className="h-3.5 w-3.5" />
          </span>
          <span className="font-mono font-semibold text-[var(--text-heading)] truncate">
            {tool.name}
          </span>
        </>
      }
      trailing={statusBadge}
    >
      <div className="space-y-2.5 text-xs">
        <div>
          <p className="mb-1 font-medium text-[var(--text-muted)]">Arguments</p>
          <pre className="overflow-x-auto rounded-lg bg-[var(--bg-surface)] p-2.5 font-mono text-[11px] border border-[var(--border-subtle)] text-[var(--text-primary)]">
            {JSON.stringify(tool.args, null, 2)}
          </pre>
        </div>
        {tool.output !== undefined && (
          <div>
            <p className="mb-1 font-medium text-[var(--text-muted)]">Output</p>
            <pre className="max-h-60 overflow-auto rounded-lg bg-[var(--bg-surface)] p-2.5 font-mono text-[11px] border border-[var(--border-subtle)] text-[var(--text-primary)] whitespace-pre-wrap">
              {tool.output}
            </pre>
          </div>
        )}
      </div>
    </Collapsible>
  );
}

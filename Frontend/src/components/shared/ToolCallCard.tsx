import { useState } from "react";
import {
  Brain,
  Calculator,
  CheckCircle2,
  Database,
  FileCode2,
  FileOutput,
  Globe,
  Image as ImageIcon,
  Info,
  Loader2,
  ShieldAlert,
  Wrench,
  XCircle,
  Youtube,
} from "lucide-react";
import { Badge, IconButton, Modal } from "@/components/ui";
import type { ToolCallRecord } from "@/types/api";

const TOOL_LABELS: Record<string, { past: string; active: string }> = {
  web_search: { past: "Searched web", active: "Searching web" },
  web_extract: { past: "Read webpage", active: "Reading webpage" },
  search_memory: { past: "Checked memory", active: "Checking memory" },
  update_memory: { past: "Updated memory", active: "Updating memory" },
  get_chat_history: { past: "Recalled chat", active: "Recalling chat" },
  search_knowledge: { past: "Searched knowledge", active: "Searching knowledge" },
  generate_file: { past: "Generated file", active: "Generating file" },
  generate_diagram: { past: "Generated diagram", active: "Generating diagram" },
  generate_image: { past: "Generated image", active: "Generating image" },
  calculate: { past: "Calculated", active: "Calculating" },
  convert_time: { past: "Converted time", active: "Converting time" },
  youtube_transcript: { past: "Fetched YouTube", active: "Fetching YouTube" },
  wikipedia_search: { past: "Checked Wikipedia", active: "Checking Wikipedia" },
  arxiv_search: { past: "Searched arXiv", active: "Searching arXiv" },
};

function toolIcon(name: string) {
  if (name === "web_search" || name === "web_extract") {
    return <Globe className="h-3 w-3" />;
  }
  if (name.includes("memory") || name === "get_chat_history") {
    return <Brain className="h-3 w-3" />;
  }
  if (name === "search_knowledge") {
    return <Database className="h-3 w-3" />;
  }
  if (name === "generate_image") {
    return <ImageIcon className="h-3 w-3" />;
  }
  if (name === "generate_diagram") {
    return <FileCode2 className="h-3 w-3" />;
  }
  if (name === "generate_file") {
    return <FileOutput className="h-3 w-3" />;
  }
  if (name === "calculate" || name === "convert_time") {
    return <Calculator className="h-3 w-3" />;
  }
  if (name === "youtube_transcript") {
    return <Youtube className="h-3 w-3" />;
  }
  return <Wrench className="h-3 w-3" />;
}

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return "";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

export function ToolCallCard({ tool }: { tool: ToolCallRecord }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const entry = TOOL_LABELS[tool.name];
  const label =
    tool.status === "running"
      ? entry?.active ?? tool.name
      : entry?.past ?? tool.name;
  const dur = formatDuration(tool.duration_ms);

  const statusIcon = (() => {
    if (tool.status === "running") {
      return <Loader2 className="h-3 w-3 animate-spin text-[var(--brand-primary)]" />;
    }
    if (tool.status === "completed") {
      return <CheckCircle2 className="h-3 w-3 text-[var(--accent-green)]" />;
    }
    if (tool.status === "approval_required") {
      return <ShieldAlert className="h-3 w-3 text-[var(--accent-warning)]" />;
    }
    return <XCircle className="h-3 w-3 text-[var(--accent-danger)]" />;
  })();

  const statusBadge = (() => {
    if (tool.status === "running") return <Badge tone="brand">Running</Badge>;
    if (tool.status === "completed") {
      return <Badge tone="success">Completed{dur ? ` · ${dur}` : ""}</Badge>;
    }
    if (tool.status === "approval_required") {
      return <Badge tone="warning">Approval needed</Badge>;
    }
    return <Badge tone="danger">{tool.status === "denied" ? "Denied" : "Failed"}</Badge>;
  })();

  return (
    <>
      <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 pl-2.5 pr-1 py-0.5 text-[11.5px] text-[var(--text-secondary)]">
        <span className="text-[var(--brand-primary)]">{toolIcon(tool.name)}</span>
        <span className="font-medium text-[var(--text-heading)]">{label}</span>
        {statusIcon}
        <IconButton
          label={`View ${tool.name} details`}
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
        title={label}
        description={`Tool: ${tool.name}`}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[var(--text-muted)]">Execution Status</span>
            {statusBadge}
          </div>

          <div>
            <p className="mb-1.5 font-medium text-[var(--text-muted)]">Arguments</p>
            <pre className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3 font-mono text-[11px] text-[var(--text-primary)]">
              {JSON.stringify(tool.args ?? {}, null, 2)}
            </pre>
          </div>

          {tool.output !== undefined && (
            <div>
              <p className="mb-1.5 font-medium text-[var(--text-muted)]">Output</p>
              <pre className="max-h-72 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3 font-mono text-[11px] text-[var(--text-primary)] whitespace-pre-wrap break-words">
                {tool.output}
              </pre>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}

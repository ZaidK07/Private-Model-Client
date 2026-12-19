import { useMemo, useState } from "react";
import {
  Brain,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  FileCode2,
  FileOutput,
  Globe,
  Image as ImageIcon,
  Info,
  Loader2,
  ShieldAlert,
  Sparkles,
  Wrench,
  XCircle,
  Youtube,
} from "lucide-react";
import { Badge, Button, IconButton, Modal } from "@/components/ui";
import { PayloadBlock } from "@/components/shared/PayloadBlock";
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
    return <Globe className="h-3.5 w-3.5" />;
  }
  if (name.includes("memory") || name === "get_chat_history") {
    return <Brain className="h-3.5 w-3.5" />;
  }
  if (name === "search_knowledge") {
    return <Database className="h-3.5 w-3.5" />;
  }
  if (name === "generate_image") {
    return <ImageIcon className="h-3.5 w-3.5" />;
  }
  if (name === "generate_diagram") {
    return <FileCode2 className="h-3.5 w-3.5" />;
  }
  if (name === "generate_file") {
    return <FileOutput className="h-3.5 w-3.5" />;
  }
  if (name === "calculate" || name === "convert_time") {
    return <Calculator className="h-3.5 w-3.5" />;
  }
  if (name === "youtube_transcript") {
    return <Youtube className="h-3.5 w-3.5" />;
  }
  return <Wrench className="h-3.5 w-3.5" />;
}

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return "";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

function getToolArgPreview(args?: Record<string, unknown>): string {
  if (!args) return "";
  const preferredKeys = ["query", "url", "expression", "title", "filename", "topic", "term"];
  for (const key of preferredKeys) {
    const val = args[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  for (const val of Object.values(args)) {
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return "";
}

function renderStatusBadge(tool: ToolCallRecord) {
  const dur = formatDuration(tool.duration_ms);
  if (tool.status === "running") return <Badge tone="brand">Running</Badge>;
  if (tool.status === "completed") {
    return <Badge tone="success">Completed{dur ? ` · ${dur}` : ""}</Badge>;
  }
  if (tool.status === "approval_required") {
    return <Badge tone="warning">Approval needed</Badge>;
  }
  return <Badge tone="danger">{tool.status === "denied" ? "Denied" : "Failed"}</Badge>;
}

function renderStatusIcon(status: ToolCallRecord["status"]) {
  if (status === "running") {
    return <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-text)] shrink-0" />;
  }
  if (status === "completed") {
    return <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-success)] shrink-0" />;
  }
  if (status === "approval_required") {
    return <ShieldAlert className="h-3.5 w-3.5 text-[var(--accent-warning)] shrink-0" />;
  }
  return <XCircle className="h-3.5 w-3.5 text-[var(--accent-danger)] shrink-0" />;
}

/**
 * Gemini-style collapsible disclosure grouping a message's reasoning trace and tool calls
 * into a single calm summary row, expandable to inspect individual steps and payloads.
 */
export function ToolActivityGroup({
  reasoning,
  tools,
  streaming = false,
}: {
  reasoning?: string;
  tools: ToolCallRecord[];
  streaming?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selectedTool, setSelectedTool] = useState<ToolCallRecord | null>(null);

  const hasReasoning = Boolean(reasoning && reasoning.trim());

  const stats = useMemo(() => {
    const running = tools.filter((t) => t.status === "running");
    const completedCount = tools.filter((t) => t.status === "completed").length;
    const failedCount = tools.filter((t) => t.status === "error" || t.status === "denied").length;
    const approvalCount = tools.filter((t) => t.status === "approval_required").length;
    const uniqueNames = Array.from(new Set(tools.map((t) => t.name)));
    const totalMs = tools.reduce((sum, t) => sum + (t.duration_ms ?? 0), 0);
    return {
      running,
      completedCount,
      failedCount,
      approvalCount,
      uniqueNames,
      totalMs,
    };
  }, [tools]);

  if (!hasReasoning && tools.length === 0) return null;

  const isRunning = streaming && stats.running.length > 0;
  const activeTool = stats.running[stats.running.length - 1];

  const summaryLabel = (() => {
    if (isRunning && activeTool) {
      const entry = TOOL_LABELS[activeTool.name];
      const base = entry?.active ?? activeTool.name;
      return tools.length > 1 ? `${base} (${tools.length} steps)` : `${base}...`;
    }
    if (tools.length === 0 && hasReasoning) {
      return streaming ? "Thinking..." : "Show thinking";
    }
    if (tools.length === 1) {
      const t = tools[0];
      const base = TOOL_LABELS[t.name]?.past ?? t.name;
      return hasReasoning ? `Thought & ${base.toLowerCase()}` : base;
    }
    if (stats.uniqueNames.length === 1) {
      const base = TOOL_LABELS[stats.uniqueNames[0]]?.past ?? stats.uniqueNames[0];
      return `${base} · ${tools.length} calls`;
    }
    return `Used ${stats.uniqueNames.length} tools · ${tools.length} calls`;
  })();

  const leadingIcon = (() => {
    if (isRunning) {
      return <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-text)] shrink-0" />;
    }
    if (tools.length === 0 && hasReasoning) {
      return <Sparkles className="h-3.5 w-3.5 text-[var(--brand-text)] shrink-0" />;
    }
    if (stats.uniqueNames.length === 1) {
      return <span className="text-[var(--brand-text)] shrink-0">{toolIcon(stats.uniqueNames[0])}</span>;
    }
    return <Wrench className="h-3.5 w-3.5 text-[var(--brand-text)] shrink-0" />;
  })();

  const selectedLabel = selectedTool
    ? TOOL_LABELS[selectedTool.name]?.past ?? selectedTool.name
    : "";

  return (
    <div className="w-full">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        pill
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className={`!h-8 !px-3 !text-xs border transition-colors ${
          isRunning || (streaming && hasReasoning && tools.length === 0)
            ? "border-[var(--brand-text)]/30 bg-[var(--brand-soft)]/50 text-[var(--text-heading)] hover:bg-[var(--brand-soft)]/80"
            : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)]"
        }`}
      >
        {leadingIcon}
        <span className={`font-medium ${isRunning || (streaming && hasReasoning && tools.length === 0) ? "pmc-thinking-text" : ""}`}>
          {summaryLabel}
        </span>

        {tools.length > 1 && !isRunning && (
          <span className="inline-flex items-center gap-2 ml-1 text-[11px] tabular-nums">
            {stats.completedCount > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[var(--accent-success)]">
                <CheckCircle2 className="h-3 w-3" />
                {stats.completedCount}
              </span>
            )}
            {stats.failedCount > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[var(--accent-danger)]">
                <XCircle className="h-3 w-3" />
                {stats.failedCount}
              </span>
            )}
            {stats.approvalCount > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[var(--accent-warning)]">
                <ShieldAlert className="h-3 w-3" />
                {stats.approvalCount}
              </span>
            )}
          </span>
        )}

        {tools.length === 1 && !isRunning && (
          <span className="ml-0.5">{renderStatusIcon(tools[0].status)}</span>
        )}

        {!isRunning && stats.totalMs > 0 && (
          <span className="text-[11px] text-[var(--text-placeholder)] tabular-nums ml-0.5">
            {formatDuration(stats.totalMs)}
          </span>
        )}

        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)] ml-0.5 shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)] ml-0.5 shrink-0" />
        )}
      </Button>

      {expanded && (
        <div className="mt-2 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50">
          {hasReasoning && (
            <div className={`px-4 py-3 ${tools.length > 0 ? "border-b border-[var(--border-subtle)]" : ""}`}>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <Sparkles className="h-3 w-3 text-[var(--brand-text)]" />
                Thought process
              </div>
              <div className="max-h-52 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                {reasoning}
              </div>
            </div>
          )}

          {tools.length > 0 && (
            <div className="divide-y divide-[var(--border-subtle)] max-h-72 overflow-y-auto">
              {tools.map((tc, index) => {
                const label =
                  tc.status === "running"
                    ? TOOL_LABELS[tc.name]?.active ?? tc.name
                    : TOOL_LABELS[tc.name]?.past ?? tc.name;
                const preview = getToolArgPreview(tc.args);
                const dur = formatDuration(tc.duration_ms);
                return (
                  <div
                    key={tc.id ?? `${tc.name}-${index}`}
                    className="flex items-center justify-between gap-3 px-4 py-2 text-xs transition-colors hover:bg-[var(--bg-hover)]/50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="text-[var(--brand-text)] shrink-0">{toolIcon(tc.name)}</span>
                      <span className="font-medium text-[var(--text-heading)] shrink-0">
                        {label}
                      </span>
                      {preview && (
                        <span
                          title={preview}
                          className="truncate text-[var(--text-muted)] font-mono text-[11px]"
                        >
                          {preview}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {dur && (
                        <span className="text-[11px] text-[var(--text-placeholder)] tabular-nums">
                          {dur}
                        </span>
                      )}
                      {renderStatusIcon(tc.status)}
                      <IconButton
                        label={`Inspect ${tc.name}`}
                        size="sm"
                        variant="ghost"
                        className="!h-6 !w-6 !rounded-full"
                        icon={<Info className="h-3.5 w-3.5" />}
                        onClick={() => setSelectedTool(tc)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <Modal
        open={Boolean(selectedTool)}
        onClose={() => setSelectedTool(null)}
        title={selectedLabel}
        description={selectedTool ? `Tool: ${selectedTool.name}` : undefined}
        maxWidthClass="max-w-xl"
      >
        {selectedTool && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[var(--text-muted)]">Execution Status</span>
              {renderStatusBadge(selectedTool)}
            </div>

            <PayloadBlock label="Arguments" value={selectedTool.args ?? {}} maxHeightClass="max-h-56" />

            {selectedTool.output !== undefined && (
              <PayloadBlock label="Output" value={selectedTool.output} maxHeightClass="max-h-72" />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

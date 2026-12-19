import { useMemo, useState } from "react";
import { Check, Code2, Copy, List } from "lucide-react";
import { Badge, Button, IconButton } from "@/components/ui";

function tryParseJson(value: unknown): { isJson: boolean; data: unknown } {
  if (value !== null && typeof value === "object") {
    return { isJson: true, data: value };
  }
  if (typeof value !== "string") {
    return { isJson: false, data: value };
  }
  const trimmed = value.trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) {
    return { isJson: false, data: value };
  }
  try {
    return { isJson: true, data: JSON.parse(trimmed) };
  } catch {
    return { isJson: false, data: value };
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function renderValue(value: unknown, depth = 0): React.ReactNode {
  if (value === null || value === undefined) {
    return <span className="font-mono text-[11px] italic text-[var(--text-placeholder)]">null</span>;
  }
  if (typeof value === "boolean") {
    return <Badge tone={value ? "success" : "neutral"}>{String(value)}</Badge>;
  }
  if (typeof value === "number") {
    return <span className="font-mono text-[11.5px] font-medium text-[var(--brand-text)] tabular-nums">{value}</span>;
  }
  if (typeof value === "string") {
    return (
      <span className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-[var(--text-primary)]">
        {value}
      </span>
    );
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="font-mono text-[11px] text-[var(--text-placeholder)]">[]</span>;
    }
    return (
      <div className="space-y-1.5">
        {value.map((item, i) => (
          <div
            key={i}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 px-2.5 py-1.5"
          >
            {renderValue(item, depth + 1)}
          </div>
        ))}
      </div>
    );
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      return <span className="font-mono text-[11px] text-[var(--text-placeholder)]">{"{}"}</span>;
    }
    return (
      <div className={`divide-y divide-[var(--border-subtle)] ${depth > 0 ? "rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/60" : ""}`}>
        {entries.map(([k, v]) => (
          <div
            key={k}
            className="grid grid-cols-[minmax(80px,auto)_1fr] items-start gap-x-3 gap-y-1 px-3 py-2"
          >
            <span className="font-mono text-[11px] font-medium text-[var(--text-muted)] pt-0.5 break-all">
              {k}
            </span>
            <div className="min-w-0">
              {k === "status" && typeof v === "string" ? (
                <Badge
                  tone={
                    v === "ok" || v === "success" || v === "completed"
                      ? "success"
                      : v === "error" || v === "failed"
                        ? "danger"
                        : "neutral"
                  }
                >
                  {v}
                </Badge>
              ) : (
                renderValue(v, depth + 1)
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }
  return <span className="text-[12px] text-[var(--text-primary)]">{String(value)}</span>;
}

/**
 * Displays tool call arguments or outputs as clean parsed key/value rows
 * with a toggle to inspect pretty-printed raw JSON and a one-click copy action.
 */
export function PayloadBlock({
  label,
  value,
  maxHeightClass = "max-h-72",
}: {
  label: string;
  value: unknown;
  maxHeightClass?: string;
}) {
  const parsed = useMemo(() => tryParseJson(value), [value]);
  const [view, setView] = useState<"parsed" | "raw">("parsed");
  const [copied, setCopied] = useState(false);

  const formattedRaw = useMemo(() => {
    if (parsed.isJson) {
      return JSON.stringify(parsed.data, null, 2);
    }
    return typeof value === "string" ? value : String(value ?? "");
  }, [parsed, value]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(formattedRaw);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
        <div className="flex items-center gap-1">
          {parsed.isJson && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              pill
              className="!h-6 !px-2 !text-[11px]"
              leftIcon={
                view === "parsed" ? (
                  <Code2 className="h-3 w-3" />
                ) : (
                  <List className="h-3 w-3" />
                )
              }
              onClick={() => setView((v) => (v === "parsed" ? "raw" : "parsed"))}
            >
              {view === "parsed" ? "JSON" : "Parsed"}
            </Button>
          )}
          <IconButton
            label={`Copy ${label.toLowerCase()}`}
            size="sm"
            variant="ghost"
            className="!h-6 !w-6 !rounded-full"
            icon={
              copied ? (
                <Check className="h-3 w-3 text-[var(--accent-success)]" />
              ) : (
                <Copy className="h-3 w-3" />
              )
            }
            onClick={() => void handleCopy()}
          />
        </div>
      </div>

      <div
        className={`${maxHeightClass} overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55`}
      >
        {parsed.isJson && view === "parsed" ? (
          isPlainObject(parsed.data) ? (
            renderValue(parsed.data)
          ) : (
            <div className="p-2.5">{renderValue(parsed.data)}</div>
          )
        ) : (
          <pre className="p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-words">
            {formattedRaw}
          </pre>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, RefreshCw, ScrollText, Search } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Switch,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { formatModelDisplayName } from "@/lib/providerModels";
import type { ResearchJobSummary, ResearchLogsPage } from "@/types/api";
import { LOG_CATEGORIES, LOG_LEVEL_TONE, formatRelativeDate } from "./utils";

export function ResearchLogsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [jobId, setJobId] = useState(searchParams.get("job_id") ?? "");
  const [category, setCategory] = useState(searchParams.get("category") ?? "");
  const [level, setLevel] = useState(searchParams.get("level") ?? "");
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    setJobId(searchParams.get("job_id") ?? "");
    setCategory(searchParams.get("category") ?? "");
    setLevel(searchParams.get("level") ?? "");
    setQ(searchParams.get("q") ?? "");
  }, [searchParams]);

  const { data: jobs = [] } = useQuery({
    queryKey: ["research-jobs"],
    queryFn: () => apiFetch<ResearchJobSummary[]>("/deep-research/jobs"),
  });

  const queryString = (() => {
    const p = new URLSearchParams();
    if (jobId) p.set("job_id", jobId);
    if (category) p.set("category", category);
    if (level) p.set("level", level);
    if (q.trim()) p.set("q", q.trim());
    p.set("limit", "150");
    return p.toString();
  })();

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["research-logs", queryString],
    queryFn: () => apiFetch<ResearchLogsPage>(`/deep-research/logs?${queryString}`),
    refetchInterval: autoRefresh ? 4000 : false,
  });

  const updateFilter = (key: string, value: string, setter: (v: string) => void) => {
    setter(value);
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const logs = data?.items ?? [];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        title="Deep Research Logs"
        subtitle="Categorized diagnostic trace for planning, searches, fetches, Reader filtering, gap checks, retries, and errors."
        actions={
          <div className="flex items-center gap-3">
            <Switch
              checked={autoRefresh}
              onChange={setAutoRefresh}
              label="Auto-refresh"
            />
            <Button
              variant="secondary"
              size="sm"
              loading={isFetching}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => refetch()}
            >
              Refresh
            </Button>
          </div>
        }
      />

      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3">
        <div className="grid gap-3 md:grid-cols-4">
          <Select
            label="Job"
            value={jobId}
            onChange={(e) => updateFilter("job_id", e.target.value, setJobId)}
            options={[
              { value: "", label: "All jobs" },
              ...jobs.map((j) => ({ value: j.id, label: j.title.slice(0, 60) })),
            ]}
          />
          <Select
            label="Category"
            value={category}
            onChange={(e) => updateFilter("category", e.target.value, setCategory)}
            options={[
              { value: "", label: "All categories" },
              ...LOG_CATEGORIES.map((c) => ({ value: c, label: c })),
            ]}
          />
          <Select
            label="Level"
            value={level}
            onChange={(e) => updateFilter("level", e.target.value, setLevel)}
            options={[
              { value: "", label: "All levels" },
              { value: "info", label: "info" },
              { value: "warning", label: "warning" },
              { value: "error", label: "error" },
            ]}
          />
          <Input
            label="Search message"
            placeholder="Filter log text..."
            value={q}
            onChange={(e) => updateFilter("q", e.target.value, setQ)}
            leftAdornment={<Search className="h-3.5 w-3.5" />}
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="w-full space-y-3">
          <p className="text-xs text-[var(--text-muted)]">
            Showing {logs.length} of {data?.total ?? 0} log entries (secrets &amp; raw HTML are automatically redacted).
          </p>

          {isLoading ? (
            <Skeleton className="h-80" />
          ) : logs.length === 0 ? (
            <EmptyState
              icon={<ScrollText className="h-8 w-8" />}
              title="No matching logs"
              description="Run a Deep Research job or clear the active filters to see diagnostic entries."
            />
          ) : (
            <Card>
              <div className="divide-y divide-[var(--border-subtle)]">
                {logs.map((log) => {
                  const hasDetails = Boolean(
                    log.details_json && Object.keys(log.details_json).length > 0
                  );
                  const isOpen = expandedId === log.id;
                  return (
                    <div key={log.id} className="px-4 py-3">
                      <button
                        type="button"
                        disabled={!hasDetails}
                        onClick={() => hasDetails && setExpandedId(isOpen ? null : log.id)}
                        className={`flex w-full items-start gap-3 text-left ${
                          hasDetails ? "cursor-pointer" : "cursor-default"
                        }`}
                      >
                        <div className="mt-0.5 text-[var(--text-muted)]">
                          {hasDetails ? (
                            isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )
                          ) : (
                            <span className="inline-block w-3.5" />
                          )}
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <Badge tone={LOG_LEVEL_TONE[log.level]} className="text-[10px] uppercase">
                            {log.level}
                          </Badge>
                          <Badge tone="neutral" className="text-[10px]">
                            {log.category}
                          </Badge>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[var(--text-primary)]">
                            {log.message}
                          </p>
                          <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                            {formatRelativeDate(log.created_at)}
                            {log.duration_ms !== null ? ` · ${log.duration_ms}ms` : ""}
                            {log.model_id ? ` · ${formatModelDisplayName(log.model_id)}` : ""}
                            {(log.input_tokens || log.output_tokens)
                              ? ` · ${log.input_tokens ?? 0} in / ${log.output_tokens ?? 0} out tok`
                              : ""}
                          </p>
                        </div>
                      </button>

                      {isOpen && hasDetails && (
                        <pre className="mt-2.5 ml-6 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-[11px] text-[var(--text-secondary)]">
                          {JSON.stringify(log.details_json, null, 2)}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

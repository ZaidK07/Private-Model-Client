import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Globe,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Telescope,
  Trash2,
  X,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/shared/MarkdownRenderer";
import {
  Alert,
  Badge,
  Button,
  ChatComposer,
  ConfirmDialog,
  IconButton,
  Input,
  Skeleton,
  Textarea,
  ThinkingIndicator,
  toast,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { formatModelDisplayName } from "@/lib/providerModels";
import { streamSseGet } from "@/lib/sse";
import type {
  BlueprintSection,
  DeepResearchSettings,
  ResearchBlueprint,
  ResearchJobDetail,
  ResearchJobSummary,
  ResearchLog,
} from "@/types/api";
import {
  JOB_STATUS_META,
  LOG_LEVEL_TONE,
  formatRelativeDate,
  formatTokens,
  formatUsd,
} from "./utils";

const STARTER_PROMPTS = [
  "Compare pgvector HNSW, pgvectorscale, and ParadeDB for multi-tenant RAG in 2026",
  "Analyze current open-weight LLM coding benchmarks, licensing, and local VRAM requirements",
  "Break down EU AI Act compliance milestones and practical engineering impacts for SaaS teams",
];

const EXEC_STAGES = [
  { key: "collecting", label: "Collect & Filter" },
  { key: "gap_checking", label: "Gap Check" },
  { key: "writing", label: "Final Write" },
  { key: "completed", label: "Complete" },
] as const;

function RenderedBlueprintCard({
  job,
  onUpdated,
  onStarted,
}: {
  job: ResearchJobDetail;
  onUpdated: (updated: ResearchJobDetail) => void;
  onStarted: (updated: ResearchJobDetail) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ResearchBlueprint>(
    () =>
      job.blueprint_json ?? {
        title: job.title,
        objective: job.prompt,
        sections: [],
        initial_queries: [job.prompt.slice(0, 180)],
        notes: "",
      }
  );
  const [queriesText, setQueriesText] = useState(() =>
    (job.blueprint_json?.initial_queries ?? []).join("\n")
  );
  const [expandedAll, setExpandedAll] = useState(true);

  useEffect(() => {
    if (!job.blueprint_json) return;
    setDraft(job.blueprint_json);
    setQueriesText((job.blueprint_json.initial_queries ?? []).join("\n"));
  }, [job.id, job.updated_at, job.blueprint_json]);

  const buildPayload = (): ResearchBlueprint => ({
    ...draft,
    initial_queries: queriesText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
  });

  const saveMutation = useMutation({
    mutationFn: (bp: ResearchBlueprint) =>
      apiFetch<ResearchJobDetail>(`/deep-research/jobs/${job.id}/blueprint`, {
        method: "PATCH",
        body: JSON.stringify(bp),
      }),
    onSuccess: (updated) => {
      onUpdated(updated);
      setEditing(false);
      toast.success("Blueprint saved.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const startMutation = useMutation({
    mutationFn: async () => {
      if (editing) {
        await apiFetch<ResearchJobDetail>(`/deep-research/jobs/${job.id}/blueprint`, {
          method: "PATCH",
          body: JSON.stringify(buildPayload()),
        });
      }
      return apiFetch<ResearchJobDetail>(`/deep-research/jobs/${job.id}/start`, {
        method: "POST",
      });
    },
    onSuccess: (updated) => {
      setEditing(false);
      onStarted(updated);
      toast.success("Deep Research started in background.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateSection = (idx: number, patch: Partial<BlueprintSection>) => {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  };

  const removeSection = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.filter((_, i) => i !== idx),
    }));
  };

  const addSection = () => {
    setDraft((prev) => ({
      ...prev,
      sections: [
        ...prev.sections,
        {
          id: `sec-${prev.sections.length + 1}`,
          heading: "New Section",
          description: "",
          key_questions: [],
        },
      ],
    }));
  };

  const bp = job.blueprint_json;
  if (!bp) return null;

  const canEdit = job.status === "awaiting_approval" || job.status === "errored";
  const isApproved = job.status !== "awaiting_approval" && job.status !== "planning";

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-sm)]">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand-text)]">
            <Telescope className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--brand-text)]">
                Research Plan
              </span>
              {isApproved ? (
                <Badge tone="success" className="text-[10px]">
                  Approved
                </Badge>
              ) : (
                <Badge tone="warning" className="text-[10px]">
                  Awaiting Approval
                </Badge>
              )}
            </div>
            <h3 className="mt-0.5 text-[15px] font-semibold text-[var(--text-heading)] leading-snug">
              {bp.title}
            </h3>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!editing && isApproved && (
            <button
              type="button"
              onClick={() => setExpandedAll((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {expandedAll ? (
                <>
                  <ChevronDown className="h-3.5 w-3.5" /> Collapse
                </>
              ) : (
                <>
                  <ChevronRight className="h-3.5 w-3.5" /> Expand
                </>
              )}
            </button>
          )}
          {canEdit && !editing && (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Pencil className="h-3 w-3" />}
              onClick={() => setEditing(true)}
            >
              Edit plan
            </Button>
          )}
          {editing && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<X className="h-3.5 w-3.5" />}
              onClick={() => {
                setDraft(bp);
                setQueriesText((bp.initial_queries ?? []).join("\n"));
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </div>

      {/* Rendered View vs Manual Edit View */}
      {editing ? (
        <div className="space-y-4 p-5">
          <Input
            label="Report Title"
            value={draft.title}
            onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
          />
          <Textarea
            label="Research Objective"
            rows={2}
            value={draft.objective}
            onChange={(e) => setDraft((p) => ({ ...p, objective: e.target.value }))}
          />

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Sections ({draft.sections.length})
              </span>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="h-3 w-3" />}
                onClick={addSection}
              >
                Add section
              </Button>
            </div>
            {draft.sections.map((sec, idx) => (
              <div
                key={sec.id || idx}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[11px] font-semibold text-[var(--brand-text)]">
                    {idx + 1}
                  </span>
                  <Input
                    value={sec.heading}
                    onChange={(e) => updateSection(idx, { heading: e.target.value })}
                    placeholder="Section heading"
                    className="flex-1"
                  />
                  <IconButton
                    label="Remove section"
                    size="sm"
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={() => removeSection(idx)}
                  />
                </div>
                <Textarea
                  rows={2}
                  value={sec.description}
                  placeholder="What this section should cover..."
                  onChange={(e) => updateSection(idx, { description: e.target.value })}
                />
                <Textarea
                  rows={2}
                  value={(sec.key_questions ?? []).join("\n")}
                  placeholder="Key questions (one per line)"
                  onChange={(e) =>
                    updateSection(idx, {
                      key_questions: e.target.value
                        .split("\n")
                        .map((q) => q.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </div>
            ))}
          </div>

          <Textarea
            label="Planned Web Search Queries (one per line)"
            rows={4}
            value={queriesText}
            onChange={(e) => setQueriesText(e.target.value)}
          />

          <Textarea
            label="Scope Notes / Constraints"
            rows={2}
            value={draft.notes}
            onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
          />

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
            <Button
              variant="secondary"
              size="sm"
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate(buildPayload())}
            >
              Save edits
            </Button>
            {job.status === "awaiting_approval" && (
              <Button
                size="sm"
                loading={startMutation.isPending}
                leftIcon={<Play className="h-3.5 w-3.5" />}
                onClick={() => startMutation.mutate()}
              >
                Save &amp; start research
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          {(expandedAll || !isApproved) && (
            <div className="space-y-5 p-5">
              {/* Objective */}
              {bp.objective && (
                <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                  {bp.objective}
                </p>
              )}

              {/* Numbered Plan Sections */}
              {bp.sections.length > 0 && (
                <div className="space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Research Steps ({bp.sections.length})
                  </p>
                  <ol className="space-y-3">
                    {bp.sections.map((sec, idx) => (
                      <li key={sec.id || idx} className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[11px] font-semibold text-[var(--brand-text)] tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1 border-l border-[var(--border-subtle)] pl-3">
                          <h4 className="text-[13.5px] font-semibold text-[var(--text-heading)]">
                            {sec.heading}
                          </h4>
                          {sec.description && (
                            <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                              {sec.description}
                            </p>
                          )}
                          {sec.key_questions && sec.key_questions.length > 0 && (
                            <ul className="mt-1.5 space-y-1">
                              {sec.key_questions.map((q, qi) => (
                                <li
                                  key={qi}
                                  className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]"
                                >
                                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--brand-text)]/60" />
                                  <span>{q}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Planned Search Queries as clean chips */}
              {bp.initial_queries.length > 0 && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <Globe className="h-3 w-3" />
                    Planned Web Searches ({bp.initial_queries.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {bp.initial_queries.map((q, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1 text-[11.5px] text-[var(--text-secondary)]"
                      >
                        <Search className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                        <span>{q}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Notes / Constraints */}
              {bp.notes && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--text-heading)]">Scope notes: </span>
                  {bp.notes}
                </div>
              )}
            </div>
          )}

          {/* Action Footer when awaiting approval */}
          {job.status === "awaiting_approval" && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
              <span className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--brand-text)]" />
                Type below to ask the Planner to adjust this plan, or start now.
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditing(true)}
                  leftIcon={<Pencil className="h-3 w-3" />}
                >
                  Edit plan
                </Button>
                <Button
                  size="sm"
                  loading={startMutation.isPending}
                  leftIcon={<Play className="h-3.5 w-3.5" />}
                  onClick={() => startMutation.mutate()}
                >
                  Start research
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function ResearchJobsPage() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [composerText, setComposerText] = useState("");
  const [jobSearch, setJobSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ResearchJobSummary | null>(null);
  const [liveLogs, setLiveLogs] = useState<ResearchLog[]>([]);
  const [logsExpanded, setLogsExpanded] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const { data: settings } = useQuery({
    queryKey: ["deep-research-settings"],
    queryFn: () => apiFetch<DeepResearchSettings>("/deep-research/settings"),
  });

  const { data: jobs = [], isLoading: jobsLoading } = useQuery({
    queryKey: ["research-jobs"],
    queryFn: () => apiFetch<ResearchJobSummary[]>("/deep-research/jobs"),
    refetchInterval: (query) => {
      const data = query.state.data ?? [];
      return data.some((j) => JOB_STATUS_META[j.status]?.active) ? 4000 : false;
    },
  });

  const filteredJobs = useMemo(() => {
    const q = jobSearch.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter(
      (j) => j.title.toLowerCase().includes(q) || j.prompt.toLowerCase().includes(q)
    );
  }, [jobs, jobSearch]);

  const selectedId = jobId ?? null;

  const { data: activeJob, isLoading: detailLoading } = useQuery({
    queryKey: ["research-job", selectedId],
    queryFn: () => apiFetch<ResearchJobDetail>(`/deep-research/jobs/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const { data: initialLogs } = useQuery({
    queryKey: ["research-job-logs", selectedId],
    queryFn: () =>
      apiFetch<{ items: ResearchLog[] }>(`/deep-research/logs?job_id=${selectedId}&limit=40`),
    enabled: Boolean(selectedId),
  });

  useEffect(() => {
    if (initialLogs?.items) {
      setLiveLogs([...initialLogs.items].reverse());
    } else {
      setLiveLogs([]);
    }
  }, [selectedId, initialLogs?.items]);

  // Collapse log drawer automatically once completed so the report preview shines
  useEffect(() => {
    if (activeJob?.status === "completed") {
      setLogsExpanded(false);
    } else if (activeJob && JOB_STATUS_META[activeJob.status]?.active) {
      setLogsExpanded(true);
    }
  }, [activeJob?.id, activeJob?.status]);

  // Live SSE subscription while selected job is actively running
  useEffect(() => {
    if (!selectedId || !activeJob || !JOB_STATUS_META[activeJob.status]?.active) {
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    streamSseGet(
      `/deep-research/jobs/${selectedId}/events`,
      (evt) => {
        if (evt.event === "job") {
          const updated = evt.data as unknown as ResearchJobDetail;
          qc.setQueryData(["research-job", selectedId], updated);
          qc.invalidateQueries({ queryKey: ["research-jobs"] });
        } else if (evt.event === "log") {
          const logRow = evt.data as unknown as ResearchLog;
          setLiveLogs((prev) =>
            prev.some((l) => l.id === logRow.id) ? prev : [...prev.slice(-79), logRow]
          );
        } else if (evt.event === "done") {
          qc.invalidateQueries({ queryKey: ["research-job", selectedId] });
          qc.invalidateQueries({ queryKey: ["research-jobs"] });
          qc.invalidateQueries({ queryKey: ["research-reports"] });
        }
      },
      ctrl.signal
    ).catch(() => {
      // Closed cleanly
    });

    return () => {
      ctrl.abort();
    };
  }, [selectedId, activeJob?.status, qc]);

  const createMutation = useMutation({
    mutationFn: (text: string) =>
      apiFetch<ResearchJobDetail>("/deep-research/jobs", {
        method: "POST",
        body: JSON.stringify({ prompt: text }),
      }),
    onSuccess: (created) => {
      setComposerText("");
      qc.invalidateQueries({ queryKey: ["research-jobs"] });
      qc.setQueryData(["research-job", created.id], created);
      navigate(`/research/${created.id}`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const reviseMutation = useMutation({
    mutationFn: ({ id, feedback }: { id: string; feedback: string }) =>
      apiFetch<ResearchJobDetail>(`/deep-research/jobs/${id}/blueprint/revise`, {
        method: "POST",
        body: JSON.stringify({ feedback }),
      }),
    onSuccess: (updated) => {
      setComposerText("");
      qc.setQueryData(["research-job", updated.id], updated);
      qc.invalidateQueries({ queryKey: ["research-jobs"] });
      toast.success("Blueprint updated.");
      setTimeout(() => scrollEndRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<ResearchJobDetail>(`/deep-research/jobs/${id}/retry`, { method: "POST" }),
    onSuccess: (updated) => {
      qc.setQueryData(["research-job", updated.id], updated);
      qc.invalidateQueries({ queryKey: ["research-jobs"] });
      toast.success(`Resuming from '${updated.checkpoint_stage}' checkpoint.`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<ResearchJobDetail>(`/deep-research/jobs/${id}/cancel`, { method: "POST" }),
    onSuccess: (updated) => {
      qc.setQueryData(["research-job", updated.id], updated);
      qc.invalidateQueries({ queryKey: ["research-jobs"] });
      toast.info("Cancel requested.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/deep-research/jobs/${id}`, { method: "DELETE" }),
    onSuccess: (_res, id) => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ["research-jobs"] });
      qc.invalidateQueries({ queryKey: ["research-reports"] });
      if (selectedId === id) navigate("/research");
      toast.success("Job deleted.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const isConfigured = settings?.is_configured ?? false;
  const isActiveRun = Boolean(activeJob && JOB_STATUS_META[activeJob.status]?.active);
  const isRevisingPlan = Boolean(activeJob && activeJob.status === "awaiting_approval");
  const isSubmitting = createMutation.isPending || reviseMutation.isPending;

  const execStageIdx = useMemo(() => {
    if (!activeJob) return -1;
    const target = activeJob.status === "errored" ? activeJob.checkpoint_stage : activeJob.status;
    return EXEC_STAGES.findIndex((s) => s.key === target);
  }, [activeJob]);

  const handleComposerSend = () => {
    const text = composerText.trim();
    if (!text || isSubmitting) return;
    if (isRevisingPlan && activeJob) {
      reviseMutation.mutate({ id: activeJob.id, feedback: text });
    } else if (isConfigured) {
      if (text.length < 5) {
        toast.info("Enter at least a short sentence describing what to research.");
        return;
      }
      createMutation.mutate(text);
    }
  };

  const handleExportMd = (job: ResearchJobDetail) => {
    if (!job.report_markdown) return;
    const blob = new Blob([job.report_markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = job.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60) || "report";
    a.download = `${safeName}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const showExecCard = Boolean(
    activeJob &&
      activeJob.status !== "planning" &&
      activeJob.status !== "awaiting_approval"
  );

  const reportPreview = useMemo(() => {
    const md = activeJob?.report_markdown;
    if (!md) return "";
    return md.length > 1400 ? `${md.slice(0, 1400).trimEnd()}\n\n...` : md;
  }, [activeJob?.report_markdown]);

  return (
    <div className="flex h-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* Left Chat-History Style Jobs Rail */}
      <aside className="flex w-[264px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--chat-sidebar-bg)]">
        <div className="p-3.5 space-y-2.5">
          <Button
            className="w-full"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => navigate("/research")}
          >
            New Research Job
          </Button>
          <Input
            pill
            placeholder="Search jobs..."
            value={jobSearch}
            onChange={(e) => setJobSearch(e.target.value)}
            leftAdornment={<Search className="h-3.5 w-3.5" />}
            className="!h-8.5 !text-xs"
          />
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {jobsLoading ? (
            <div className="space-y-2 p-2">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : filteredJobs.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
              {jobSearch.trim() ? "No matching jobs." : "No research jobs yet."}
            </p>
          ) : (
            filteredJobs.map((job) => {
              const meta = JOB_STATUS_META[job.status];
              const isSelected = job.id === selectedId;
              return (
                <div
                  key={job.id}
                  onClick={() => navigate(`/research/${job.id}`)}
                  className={`group flex items-start gap-2 rounded-xl px-3 py-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {meta.active && (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--brand-text)]" />
                      )}
                      <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {job.title}
                      </p>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[10.5px] text-[var(--text-muted)]">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          meta.tone === "success"
                            ? "bg-[var(--accent-success)]"
                            : meta.tone === "danger"
                              ? "bg-[var(--accent-danger-solid)]"
                              : meta.tone === "warning"
                                ? "bg-[var(--accent-warning-solid)]"
                                : meta.tone === "brand"
                                  ? "bg-[var(--brand-primary)]"
                                  : "bg-[var(--text-placeholder)]"
                        }`}
                      />
                      <span>{meta.label}</span>
                      <span>· {job.source_counts.filtered} src</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete job"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(job);
                    }}
                    className="opacity-0 group-hover:opacity-100 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent-danger)] transition-opacity cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Chat-Style Area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {!selectedId ? (
          /* Centered Gemini-style Empty State */
          <div className="flex flex-1 flex-col items-center justify-center px-6 pb-10">
            <div className="w-full max-w-3xl space-y-6">
              <div className="flex flex-col items-center text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand-text)] shadow-[var(--shadow-sm)]">
                  <Telescope className="h-6 w-6" />
                </div>
                <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-heading)]">
                  Deep Research
                </h1>
                <p className="mt-1.5 max-w-lg text-sm text-[var(--text-muted)]">
                  Describe a topic. Your Planner builds an editable research blueprint, then your Reader and Writer models run in the background to compile a cited report.
                </p>
              </div>

              {settings && !isConfigured && (
                <Alert tone="warning" title="Configure your Reader & Planner/Writer models first">
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Pick both models in <strong>Settings → Deep Research</strong> before starting a run.
                    </span>
                    <Link to="/settings?tab=deep_research">
                      <Button size="sm" variant="secondary">
                        Open Model Settings
                      </Button>
                    </Link>
                  </div>
                </Alert>
              )}

              <ChatComposer
                value={composerText}
                onChange={setComposerText}
                onSend={handleComposerSend}
                isStreaming={isSubmitting}
                canSend={isConfigured && composerText.trim().length >= 5}
                placeholder="What would you like me to research in depth?"
                leftExtras={
                  <Link
                    to="/settings?tab=deep_research"
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    {isConfigured ? (
                      <span>
                        {formatModelDisplayName(settings?.reader_model_id ?? "")} →{" "}
                        {formatModelDisplayName(settings?.writer_model_id ?? "")}
                      </span>
                    ) : (
                      <span>Model settings</span>
                    )}
                  </Link>
                }
              />

              <div className="flex flex-wrap items-center justify-center gap-2">
                {STARTER_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setComposerText(sample)}
                    className="max-w-xs truncate rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)] hover:border-[var(--brand-text)]/40 hover:bg-[var(--brand-soft)] hover:text-[var(--brand-text)] transition-colors cursor-pointer"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* Active Job Chat Thread */
          <>
            {/* Compact Top Header Bar */}
            <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5">
              <div className="flex items-center gap-2.5 min-w-0">
                <h1 className="truncate text-sm font-semibold text-[var(--text-heading)]">
                  {activeJob?.title ?? "Loading..."}
                </h1>
                {activeJob && (
                  <Badge tone={JOB_STATUS_META[activeJob.status].tone} className="shrink-0">
                    {JOB_STATUS_META[activeJob.status].label}
                  </Badge>
                )}
              </div>

              {activeJob && (
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    title={`${activeJob.reader_model_id} → ${activeJob.writer_model_id}`}
                    className="hidden md:inline text-[11px] text-[var(--text-muted)]"
                  >
                    {formatModelDisplayName(activeJob.reader_model_id)} →{" "}
                    {formatModelDisplayName(activeJob.writer_model_id)}
                  </span>
                  <Link to={`/research/logs?job_id=${activeJob.id}`}>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<ScrollText className="h-3.5 w-3.5" />}
                    >
                      Logs
                    </Button>
                  </Link>
                  {activeJob.status === "completed" && (
                    <Link to={`/research/reports/${activeJob.id}`}>
                      <Button size="sm" leftIcon={<FileText className="h-3.5 w-3.5" />}>
                        Open Report
                      </Button>
                    </Link>
                  )}
                  <IconButton
                    label="Delete job"
                    size="sm"
                    icon={<Trash2 className="h-4 w-4" />}
                    onClick={() => setDeleteTarget(activeJob)}
                  />
                </div>
              )}
            </header>

            {/* Scrollable Thread */}
            <div className="flex-1 overflow-y-auto px-5 py-6">
              {detailLoading || !activeJob ? (
                <div className="mx-auto max-w-3xl space-y-4">
                  <Skeleton className="ml-auto h-14 w-2/3 rounded-2xl" />
                  <Skeleton className="h-72 rounded-2xl" />
                </div>
              ) : (
                <div className="mx-auto max-w-3xl space-y-5">
                  {/* Turn 1: User Prompt Bubble */}
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-3xl rounded-br-md bg-[var(--brand-soft)] px-5 py-3 text-[14px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
                      {activeJob.prompt}
                    </div>
                  </div>

                  {/* Turn 2: Planning Indicator OR Rendered Blueprint Card */}
                  {activeJob.status === "planning" && !activeJob.blueprint_json ? (
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-2">
                      <ThinkingIndicator label="Drafting your research blueprint..." />
                      <p className="text-xs text-[var(--text-muted)]">
                        Using <strong>{formatModelDisplayName(activeJob.writer_model_id)}</strong> to break your topic into sections and search queries.
                      </p>
                    </div>
                  ) : activeJob.blueprint_json ? (
                    <RenderedBlueprintCard
                      job={activeJob}
                      onUpdated={(u) => qc.setQueryData(["research-job", u.id], u)}
                      onStarted={(u) => {
                        qc.setQueryData(["research-job", u.id], u);
                        qc.invalidateQueries({ queryKey: ["research-jobs"] });
                      }}
                    />
                  ) : null}

                  {/* Turn 3: Revising Spinner Overlay */}
                  {reviseMutation.isPending && (
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-3.5">
                      <ThinkingIndicator label="Revising research blueprint with your feedback..." />
                    </div>
                  )}

                  {/* Turn 4: Execution Progress Card (Collecting -> Gap Check -> Writing) */}
                  {showExecCard && (
                    <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-sm)]">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {EXEC_STAGES.map((stage, idx) => {
                            const done = execStageIdx > idx || activeJob.status === "completed";
                            const current =
                              execStageIdx === idx && activeJob.status !== "completed";
                            return (
                              <div key={stage.key} className="flex items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                                    done
                                      ? "bg-[var(--accent-success-soft)] text-[var(--accent-success)]"
                                      : current
                                        ? "bg-[var(--brand-soft)] text-[var(--brand-text)]"
                                        : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                                  }`}
                                >
                                  {done && <CheckCircle2 className="h-3 w-3" />}
                                  {current && isActiveRun && (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  )}
                                  {stage.label}
                                </span>
                                {idx < EXEC_STAGES.length - 1 && (
                                  <ArrowRight className="h-3 w-3 text-[var(--text-placeholder)]" />
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-2">
                          {isActiveRun && (
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={cancelMutation.isPending}
                              onClick={() => cancelMutation.mutate(activeJob.id)}
                            >
                              Cancel
                            </Button>
                          )}
                          {(activeJob.status === "errored" || activeJob.status === "cancelled") && (
                            <Button
                              size="sm"
                              loading={retryMutation.isPending}
                              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                              onClick={() => retryMutation.mutate(activeJob.id)}
                            >
                              Retry
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Compact Metrics Strip */}
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[var(--border-subtle)] px-5 py-2.5 text-xs text-[var(--text-secondary)]">
                        <span>
                          Sources:{" "}
                          <strong className="text-[var(--text-heading)]">
                            {activeJob.source_counts.filtered}
                          </strong>
                          /{activeJob.source_counts.total} filtered
                          {activeJob.source_counts.failed > 0 && (
                            <span className="text-[var(--accent-danger)]">
                              {" "}
                              ({activeJob.source_counts.failed} failed)
                            </span>
                          )}
                        </span>
                        <span>
                          Gap loops:{" "}
                          <strong className="text-[var(--text-heading)]">
                            {activeJob.gap_round}/{activeJob.max_gap_rounds}
                          </strong>
                        </span>
                        <span>
                          Reader:{" "}
                          <strong className="text-[var(--text-heading)]">
                            {formatTokens(
                              activeJob.reader_input_tokens + activeJob.reader_output_tokens
                            )}
                          </strong>{" "}
                          tok
                        </span>
                        <span>
                          Writer:{" "}
                          <strong className="text-[var(--text-heading)]">
                            {formatTokens(
                              activeJob.writer_input_tokens + activeJob.writer_output_tokens
                            )}
                          </strong>{" "}
                          tok
                        </span>
                        <span>
                          Cost:{" "}
                          <strong className="text-[var(--text-heading)]">
                            {formatUsd(activeJob.estimated_cost_usd)}
                          </strong>
                        </span>
                      </div>

                      {/* Inline Error Callout */}
                      {activeJob.status === "errored" && (
                        <div className="border-b border-[var(--border-subtle)] px-5 py-3">
                          <Alert
                            tone="danger"
                            title={`Paused with error at checkpoint '${activeJob.checkpoint_stage}'`}
                          >
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                              <span>{activeJob.error_message}</span>
                              <Link to={`/research/logs?job_id=${activeJob.id}&level=error`}>
                                <Button size="sm" variant="secondary">
                                  Diagnose in Logs
                                </Button>
                              </Link>
                            </div>
                          </Alert>
                        </div>
                      )}

                      {/* Collapsible Live Trace Log */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setLogsExpanded((v) => !v)}
                          className="flex w-full items-center justify-between px-5 py-2.5 text-left text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {logsExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            Activity trace ({liveLogs.length} events)
                          </span>
                          <Link
                            to={`/research/logs?job_id=${activeJob.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-[var(--brand-text)] hover:underline"
                          >
                            Open full logs
                          </Link>
                        </button>

                        {logsExpanded && (
                          <div className="max-h-64 overflow-y-auto border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                            {liveLogs.length === 0 ? (
                              <p className="px-5 py-3 text-xs text-[var(--text-muted)]">
                                Waiting for first step...
                              </p>
                            ) : (
                              liveLogs.map((log) => (
                                <div
                                  key={log.id}
                                  className="flex items-start gap-2.5 px-5 py-2 text-xs"
                                >
                                  <Badge
                                    tone={LOG_LEVEL_TONE[log.level]}
                                    className="shrink-0 text-[10px]"
                                  >
                                    {log.category}
                                  </Badge>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[var(--text-primary)]">{log.message}</p>
                                    <p className="text-[10px] text-[var(--text-muted)]">
                                      {formatRelativeDate(log.created_at)}
                                      {log.duration_ms ? ` · ${log.duration_ms}ms` : ""}
                                    </p>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Error during initial planning (before blueprint exists) */}
                  {activeJob.status === "errored" && !activeJob.blueprint_json && (
                    <Alert tone="danger" title="Planning failed">
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {activeJob.error_message}
                        </span>
                        <Button
                          size="sm"
                          loading={retryMutation.isPending}
                          onClick={() => retryMutation.mutate(activeJob.id)}
                        >
                          Retry Planning
                        </Button>
                      </div>
                    </Alert>
                  )}

                  {/* Turn 5: Completed Report Preview Card */}
                  {activeJob.status === "completed" && activeJob.report_markdown && (
                    <div className="overflow-hidden rounded-2xl border border-[var(--accent-success)]/30 bg-[var(--bg-elevated)] shadow-[var(--shadow-sm)]">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--accent-success-soft)]/50 px-5 py-3">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-[var(--accent-success)]" />
                          <span className="text-xs font-semibold text-[var(--text-heading)]">
                            Final Report Ready
                          </span>
                          {activeJob.citation_audit_json && (
                            <Badge tone="success" className="text-[10px]">
                              {activeJob.citation_audit_json.cited_codes.length} cited ·{" "}
                              {activeJob.citation_audit_json.total_sources} sources
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            leftIcon={<Download className="h-3.5 w-3.5" />}
                            onClick={() => handleExportMd(activeJob)}
                          >
                            .md
                          </Button>
                          <Link to={`/research/reports/${activeJob.id}`}>
                            <Button size="sm" leftIcon={<FileText className="h-3.5 w-3.5" />}>
                              Open Full Report
                            </Button>
                          </Link>
                        </div>
                      </div>
                      <div className="relative max-h-[380px] overflow-hidden p-5">
                        <MarkdownRenderer content={reportPreview} />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[var(--bg-elevated)] to-transparent" />
                      </div>
                      <div className="flex justify-center border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-2.5">
                        <Link
                          to={`/research/reports/${activeJob.id}`}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--brand-text)] hover:underline"
                        >
                          Read full report with clickable citations &amp; audit
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  )}

                  <div ref={scrollEndRef} />
                </div>
              )}
            </div>

            {/* Floating Bottom Chat Composer */}
            <div className="shrink-0 px-5 pt-2 pb-4">
              <ChatComposer
                value={composerText}
                onChange={setComposerText}
                onSend={handleComposerSend}
                onStop={
                  isActiveRun && activeJob
                    ? () => cancelMutation.mutate(activeJob.id)
                    : undefined
                }
                isStreaming={isActiveRun || isSubmitting}
                canSend={
                  isRevisingPlan
                    ? composerText.trim().length >= 2 && !isSubmitting
                    : isConfigured && composerText.trim().length >= 5 && !isSubmitting
                }
                placeholder={
                  isRevisingPlan
                    ? "Ask the Planner to revise this blueprint (e.g. add a pricing table, focus on 2026)..."
                    : isActiveRun
                      ? "Deep Research is running in the background — safe to leave this page"
                      : "Start a new Deep Research topic..."
                }
                leftExtras={
                  <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                    <Sparkles className="h-3 w-3 text-[var(--brand-text)]" />
                    {isRevisingPlan ? "Revising plan" : "New research job"}
                  </span>
                }
              />
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        loading={deleteMutation.isPending}
        title="Delete Research Job"
        description={`Delete "${deleteTarget?.title ?? ""}" along with all collected sources, report data, and logs?`}
        confirmLabel="Delete Job"
      />
    </div>
  );
}

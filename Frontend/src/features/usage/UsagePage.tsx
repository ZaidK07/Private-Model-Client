import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Coins,
  Cpu,
  ExternalLink,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Zap,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  DatePicker,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  toast,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import {
  buildProviderDisplayNameMap,
  formatModelDisplayName,
} from "@/lib/providerModels";
import type {
  FetchAllModelPricingResponse,
  FetchModelPricingResult,
  ModelPricingDeleteResponse,
  ModelPricingMutateResponse,
  ProviderConfig,
  UsageBreakdownItem,
  UsageEvent,
  UsageSummary,
} from "@/types/api";

function formatRate(raw: string | null | undefined): string {
  if (raw == null) return "—";
  const num = Number(raw);
  if (!Number.isFinite(num)) return "—";
  if (num === 0) return "$0";
  if (num < 0.01) return `$${num.toFixed(4)}`;
  return `$${num.toFixed(num < 1 ? 3 : 2).replace(/\.?0+$/, (m) => (m.includes(".") ? "" : m))}`;
}

function formatInputRateValue(raw: string | null | undefined): string {
  if (raw == null) return "";
  const num = Number(raw);
  if (!Number.isFinite(num)) return "";
  return String(num);
}

export function UsagePage() {
  const queryClient = useQueryClient();
  const [days, setDays] = useState("30");
  const [filterDate, setFilterDate] = useState("");
  const [fetchingModelId, setFetchingModelId] = useState<string | null>(null);
  const [editingModel, setEditingModel] = useState<UsageBreakdownItem | null>(null);
  const [inRateInput, setInRateInput] = useState("");
  const [outRateInput, setOutRateInput] = useState("");
  const [noteInput, setNoteInput] = useState("");

  const { data: summary, isLoading } = useQuery({
    queryKey: ["usage-summary", days],
    queryFn: () => apiFetch<UsageSummary>(`/usage/summary?days=${days}`),
  });

  const { data: events = [] } = useQuery({
    queryKey: ["usage-events"],
    queryFn: () => apiFetch<UsageEvent[]>("/usage/events?limit=30"),
  });

  const { data: providers } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });

  const displayNames = buildProviderDisplayNameMap(providers);
  const prettyName = (id: string) => formatModelDisplayName(id, displayNames);

  const invalidateUsage = () => {
    void queryClient.invalidateQueries({ queryKey: ["usage-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["usage-events"] });
    void queryClient.invalidateQueries({ queryKey: ["model-pricing"] });
    void queryClient.invalidateQueries({ queryKey: ["research-jobs"] });
    void queryClient.invalidateQueries({ queryKey: ["research-reports"] });
  };

  const fetchOneMutation = useMutation({
    mutationFn: async (params: { model_id: string; provider_type?: string | null }) => {
      setFetchingModelId(params.model_id);
      return apiFetch<FetchModelPricingResult>("/usage/pricing/fetch", {
        method: "POST",
        body: JSON.stringify({
          model_id: params.model_id,
          provider_type: params.provider_type ?? null,
        }),
      });
    },
    onSuccess: (res) => {
      invalidateUsage();
      if (res.status === "updated" && res.pricing) {
        toast.success(
          `Updated price for ${prettyName(res.model_id)}`,
          `${formatRate(res.pricing.input_per_1m_usd)} in / ${formatRate(res.pricing.output_per_1m_usd)} out per 1M · recalculated ${res.updated_events} events` +
            (res.updated_jobs > 0 ? ` & ${res.updated_jobs} research jobs` : "")
        );
        if (editingModel?.key === res.model_id) {
          setInRateInput(formatInputRateValue(res.pricing.input_per_1m_usd));
          setOutRateInput(formatInputRateValue(res.pricing.output_per_1m_usd));
          setNoteInput(res.pricing.source_note ?? "");
          setEditingModel({
            ...editingModel,
            has_pricing: true,
            input_per_1m_usd: res.pricing.input_per_1m_usd,
            output_per_1m_usd: res.pricing.output_per_1m_usd,
            pricing_source: res.pricing.source,
            pricing_source_url: res.pricing.source_url,
            pricing_source_note: res.pricing.source_note,
            pricing_fetched_at: res.pricing.fetched_at,
          });
        }
      } else if (res.status === "not_found") {
        toast.info(
          `No price found for ${prettyName(res.model_id)}`,
          res.message ?? "You can set the price manually using the edit button."
        );
      } else {
        toast.error(`Failed to fetch price for ${prettyName(res.model_id)}`, res.message ?? undefined);
      }
    },
    onError: (err: Error) => {
      toast.error("Price lookup failed", err.message);
    },
    onSettled: () => {
      setFetchingModelId(null);
    },
  });

  const fetchAllMutation = useMutation({
    mutationFn: (onlyMissing: boolean) =>
      apiFetch<FetchAllModelPricingResponse>("/usage/pricing/fetch-all", {
        method: "POST",
        body: JSON.stringify({ only_missing: onlyMissing }),
      }),
    onSuccess: (res) => {
      invalidateUsage();
      if (res.results.length === 0) {
        toast.info("All models already have prices", "Use Refresh Prices to re-check from the web.");
      } else if (res.failed_count === 0) {
        toast.success(
          `Updated ${res.updated_count} model${res.updated_count === 1 ? "" : "s"}`,
          "Historical usage and research costs have been recalculated."
        );
      } else {
        toast.info(
          `Updated ${res.updated_count}, ${res.failed_count} not found`,
          "Missing models can be set manually via the edit icon."
        );
      }
    },
    onError: (err: Error) => {
      toast.error("Bulk price lookup failed", err.message);
    },
  });

  const saveManualMutation = useMutation({
    mutationFn: (payload: {
      model_id: string;
      provider_type?: string | null;
      input_per_1m_usd: string;
      output_per_1m_usd: string;
      source_note?: string;
    }) =>
      apiFetch<ModelPricingMutateResponse>("/usage/pricing", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      invalidateUsage();
      toast.success(
        `Saved price for ${prettyName(res.pricing.model_id)}`,
        `Recalculated ${res.updated_events} events` +
          (res.updated_jobs > 0 ? ` & ${res.updated_jobs} research jobs` : "")
      );
      setEditingModel(null);
    },
    onError: (err: Error) => {
      toast.error("Could not save price", err.message);
    },
  });

  const deletePriceMutation = useMutation({
    mutationFn: (modelId: string) =>
      apiFetch<ModelPricingDeleteResponse>(
        `/usage/pricing?model_id=${encodeURIComponent(modelId)}`,
        { method: "DELETE" }
      ),
    onSuccess: (res) => {
      invalidateUsage();
      toast.success(
        `Cleared price for ${prettyName(res.model_id)}`,
        `Reset ${res.updated_events} events` +
          (res.updated_jobs > 0 ? ` & ${res.updated_jobs} research jobs` : "") +
          " to $0.00"
      );
      setEditingModel(null);
    },
    onError: (err: Error) => {
      toast.error("Could not clear price", err.message);
    },
  });

  const openEditModal = (item: UsageBreakdownItem) => {
    setEditingModel(item);
    setInRateInput(formatInputRateValue(item.input_per_1m_usd));
    setOutRateInput(formatInputRateValue(item.output_per_1m_usd));
    setNoteInput(item.pricing_source_note ?? "");
  };

  const handleSaveManual = () => {
    if (!editingModel) return;
    const inVal = Number(inRateInput);
    const outVal = Number(outRateInput);
    if (
      inRateInput.trim() === "" ||
      outRateInput.trim() === "" ||
      !Number.isFinite(inVal) ||
      !Number.isFinite(outVal) ||
      inVal < 0 ||
      outVal < 0
    ) {
      toast.error("Invalid rates", "Enter non-negative USD prices per 1M tokens.");
      return;
    }
    saveManualMutation.mutate({
      model_id: editingModel.key,
      provider_type: editingModel.provider_type ?? null,
      input_per_1m_usd: inRateInput.trim(),
      output_per_1m_usd: outRateInput.trim(),
      source_note: noteInput.trim() || undefined,
    });
  };

  const maxDailyTokens = Math.max(
    1,
    ...(summary?.daily.map((d) => d.input_tokens + d.output_tokens) ?? [1])
  );

  const visibleEvents = filterDate
    ? events.filter((ev) => ev.created_at.slice(0, 10) === filterDate)
    : events;

  const pricedModels = new Set(
    (summary?.by_model ?? []).filter((m) => m.has_pricing).map((m) => m.key.toLowerCase())
  );
  const unpricedCount = summary?.unpriced_models_count ?? 0;
  const hasModels = (summary?.by_model.length ?? 0) > 0;

  return (
    <div className="min-h-full bg-[var(--bg-canvas)]">
      <PageHeader
        title="Usage & Cost Analytics"
        subtitle="Every chat turn, tool call, auto-title, memory distillation, and pricing lookup logged per account."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {hasModels && (
              <Button
                variant={unpricedCount > 0 ? "primary" : "secondary"}
                size="sm"
                leftIcon={
                  unpricedCount > 0 ? (
                    <Search className="h-3.5 w-3.5" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )
                }
                loading={fetchAllMutation.isPending}
                onClick={() => fetchAllMutation.mutate(unpricedCount > 0)}
              >
                {unpricedCount > 0
                  ? `Fetch Missing Prices (${unpricedCount})`
                  : "Refresh All Prices"}
              </Button>
            )}
            <div className="w-40">
              <DatePicker
                pill
                placeholder="Filter by date"
                value={filterDate}
                onChange={setFilterDate}
              />
            </div>
            <div className="w-40">
              <Select
                pill
                options={[
                  { value: "7", label: "Last 7 days" },
                  { value: "30", label: "Last 30 days" },
                  { value: "90", label: "Last 90 days" },
                ]}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
          </div>
        }
      />

      <div className="p-6 space-y-5">
        {isLoading || !summary ? (
          <div className="grid gap-4 md:grid-cols-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Total Requests"
                value={summary.total_requests.toLocaleString()}
                icon={<Activity className="h-5 w-5" />}
                tone="brand"
              />
              <StatCard
                label="Input Tokens"
                value={summary.total_input_tokens.toLocaleString()}
                icon={<Zap className="h-5 w-5" />}
                tone="neutral"
              />
              <StatCard
                label="Output Tokens"
                value={summary.total_output_tokens.toLocaleString()}
                icon={<Cpu className="h-5 w-5" />}
                tone="success"
                hint={
                  summary.total_reasoning_tokens > 0
                    ? `Includes ${summary.total_reasoning_tokens.toLocaleString()} reasoning`
                    : undefined
                }
              />
              <StatCard
                label="Est. Cost (USD)"
                value={`$${Number(summary.total_cost_usd).toFixed(4)}`}
                icon={<Coins className="h-5 w-5" />}
                tone="warning"
                hint={
                  unpricedCount > 0
                    ? `${unpricedCount} model${unpricedCount === 1 ? "" : "s"} missing price`
                    : hasModels
                      ? "From stored model rates"
                      : undefined
                }
              />
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Daily Token Volume</CardTitle>
                </CardHeader>
                <CardBody className="space-y-3">
                  {summary.daily.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No usage recorded in this window.
                    </p>
                  ) : (
                    summary.daily.map((d) => {
                      const total = d.input_tokens + d.output_tokens;
                      const pct = Math.max(4, Math.round((total / maxDailyTokens) * 100));
                      return (
                        <div key={d.date} className="space-y-1.5 text-xs">
                          <div className="flex justify-between">
                            <span className="font-mono text-[var(--text-heading)]">{d.date}</span>
                            <span className="text-[var(--text-muted)] tabular-nums">
                              {total.toLocaleString()} tok · ${Number(d.estimated_cost_usd).toFixed(4)}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[var(--bg-track)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--brand-primary)]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardBody>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Breakdown by Model</CardTitle>
                  {hasModels && unpricedCount > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                      loading={fetchAllMutation.isPending}
                      onClick={() => fetchAllMutation.mutate(false)}
                    >
                      Refresh all
                    </Button>
                  )}
                </CardHeader>
                <CardBody className="space-y-2.5">
                  {summary.by_model.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">No model usage yet.</p>
                  ) : (
                    summary.by_model.map((m) => {
                      const isFetchingThis = fetchingModelId === m.key && fetchOneMutation.isPending;
                      return (
                        <div
                          key={m.key}
                          className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p
                                title={m.key}
                                className="truncate font-medium text-[var(--text-heading)]"
                              >
                                {prettyName(m.key)}
                              </p>
                              {m.has_pricing ? (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(m)}
                                  title={
                                    m.pricing_source_note ??
                                    `Stored ${m.pricing_source === "manual" ? "manually" : "from web search"} — click to edit`
                                  }
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-secondary)] hover:border-[var(--brand-primary)] transition-colors"
                                >
                                  {formatRate(m.input_per_1m_usd)} / {formatRate(m.output_per_1m_usd)} per 1M
                                </button>
                              ) : (
                                <Badge tone="warning" className="!px-2 !py-0 !text-[10px]">
                                  No price
                                </Badge>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                              {m.requests} reqs · {m.input_tokens.toLocaleString()} in /{" "}
                              {m.output_tokens.toLocaleString()} out
                              {(m.reasoning_tokens ?? 0) > 0
                                ? ` (${m.reasoning_tokens?.toLocaleString()} reasoning)`
                                : ""}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <Badge tone={m.has_pricing ? "brand" : "neutral"}>
                              ${Number(m.estimated_cost_usd).toFixed(4)}
                            </Badge>
                            <IconButton
                              label={`Search web for ${prettyName(m.key)} price`}
                              title={`Search web for ${prettyName(m.key)} price`}
                              variant="secondary"
                              size="sm"
                              disabled={fetchAllMutation.isPending || isFetchingThis}
                              icon={
                                <Search
                                  className={`h-3.5 w-3.5 ${isFetchingThis ? "animate-pulse" : ""}`}
                                />
                              }
                              onClick={() =>
                                fetchOneMutation.mutate({
                                  model_id: m.key,
                                  provider_type: m.provider_type,
                                })
                              }
                            />
                            <IconButton
                              label={`Edit price for ${prettyName(m.key)}`}
                              title={`Edit price for ${prettyName(m.key)}`}
                              variant="ghost"
                              size="sm"
                              icon={<Pencil className="h-3.5 w-3.5" />}
                              onClick={() => openEditModal(m)}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardBody>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Recent Activity Ledger</CardTitle>
              </CardHeader>
              <CardBody className="!p-0">
                <Table>
                  <TableHead>
                    <TableRow className="hover:bg-transparent">
                      <TableHeaderCell>Model</TableHeaderCell>
                      <TableHeaderCell>Call Type</TableHeaderCell>
                      <TableHeaderCell>In / Out Tokens</TableHeaderCell>
                      <TableHeaderCell>Latency</TableHeaderCell>
                      <TableHeaderCell>Est. Cost</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {visibleEvents.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-[var(--text-muted)]">
                          No usage events logged{filterDate ? ` on ${filterDate}` : " yet"}.
                        </TableCell>
                      </TableRow>
                    ) : (
                      visibleEvents.map((ev) => {
                        const isUnpriced =
                          (ev.input_tokens > 0 || ev.output_tokens > 0) &&
                          !pricedModels.has(ev.model_id.toLowerCase()) &&
                          Number(ev.estimated_cost_usd) === 0;
                        return (
                          <TableRow key={ev.id}>
                            <TableCell
                              title={ev.model_id}
                              className="font-medium text-[var(--text-heading)]"
                            >
                              {prettyName(ev.model_id)}
                            </TableCell>
                            <TableCell>
                              <Badge tone="neutral">{ev.call_type}</Badge>
                            </TableCell>
                            <TableCell className="font-mono tabular-nums">
                              {ev.input_tokens.toLocaleString()} / {ev.output_tokens.toLocaleString()}
                            </TableCell>
                            <TableCell className="tabular-nums">{ev.latency_ms}ms</TableCell>
                            <TableCell className="font-mono tabular-nums">
                              <span>${Number(ev.estimated_cost_usd).toFixed(6)}</span>
                              {isUnpriced && (
                                <span className="ml-1.5 text-[10px] font-sans text-[var(--accent-warning)]">
                                  unpriced
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </CardBody>
            </Card>
          </>
        )}
      </div>

      <Modal
        open={editingModel !== null}
        onClose={() => setEditingModel(null)}
        title={editingModel ? `Pricing for ${prettyName(editingModel.key)}` : "Model Pricing"}
        description={
          editingModel
            ? `Model ID: ${editingModel.key} · Stored USD per 1M tokens. Saving recalculates all historical usage and research costs.`
            : "Stored per-account USD rates per 1M tokens. Saving recalculates all historical usage and research costs."
        }
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <div>
              {editingModel?.has_pricing && (
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  loading={deletePriceMutation.isPending}
                  onClick={() => editingModel && deletePriceMutation.mutate(editingModel.key)}
                >
                  Clear Price
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setEditingModel(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={saveManualMutation.isPending}
                onClick={handleSaveManual}
              >
                Save Price
              </Button>
            </div>
          </div>
        }
      >
        {editingModel && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3.5 py-2.5 text-xs">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <Badge tone={editingModel.has_pricing ? "success" : "warning"}>
                    {editingModel.has_pricing
                      ? editingModel.pricing_source === "manual"
                        ? "Manual override"
                        : "Web search"
                      : "No price set"}
                  </Badge>
                  {editingModel.pricing_fetched_at && (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Updated {new Date(editingModel.pricing_fetched_at).toLocaleDateString()}
                    </span>
                  )}
                </div>
                {editingModel.pricing_source_url && (
                  <a
                    href={editingModel.pricing_source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 truncate text-[11px] text-[var(--brand-text)] hover:underline max-w-full"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span className="truncate">{editingModel.pricing_source_url}</span>
                  </a>
                )}
              </div>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Search className="h-3.5 w-3.5" />}
                loading={fetchingModelId === editingModel.key && fetchOneMutation.isPending}
                onClick={() =>
                  fetchOneMutation.mutate({
                    model_id: editingModel.key,
                    provider_type: editingModel.provider_type,
                  })
                }
              >
                Search Web
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Input USD / 1M tokens"
                type="number"
                step="any"
                min="0"
                placeholder="e.g. 2.50"
                value={inRateInput}
                onChange={(e) => setInRateInput(e.target.value)}
              />
              <Input
                label="Output USD / 1M tokens"
                type="number"
                step="any"
                min="0"
                placeholder="e.g. 10.00"
                value={outRateInput}
                onChange={(e) => setOutRateInput(e.target.value)}
              />
            </div>

            <Input
              label="Source note (optional)"
              placeholder="e.g. Standard pay-as-you-go API pricing"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />

            <p className="text-[11px] text-[var(--text-muted)]">
              Cached input tokens are billed at the standard input rate. Reasoning tokens are
              counted under output tokens and billed at the output rate (without double-counting).
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

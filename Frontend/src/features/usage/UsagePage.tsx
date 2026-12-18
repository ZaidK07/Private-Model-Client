import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Coins, Cpu, Zap } from "lucide-react";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  DatePicker,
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
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import type { UsageEvent, UsageSummary } from "@/types/api";

export function UsagePage() {
  const [days, setDays] = useState("30");
  const [filterDate, setFilterDate] = useState("");

  const { data: summary, isLoading } = useQuery({
    queryKey: ["usage-summary", days],
    queryFn: () => apiFetch<UsageSummary>(`/usage/summary?days=${days}`),
  });

  const { data: events = [] } = useQuery({
    queryKey: ["usage-events"],
    queryFn: () => apiFetch<UsageEvent[]>("/usage/events?limit=30"),
  });

  const maxDailyTokens = Math.max(
    1,
    ...(summary?.daily.map((d) => d.input_tokens + d.output_tokens) ?? [1])
  );

  const visibleEvents = filterDate
    ? events.filter((ev) => ev.created_at.slice(0, 10) === filterDate)
    : events;

  return (
    <div className="min-h-full bg-[var(--bg-canvas)]">
      <PageHeader
        title="Usage & Cost Analytics"
        subtitle="Every chat turn, tool call, auto-title, and memory distillation logged per account."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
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
              />
              <StatCard
                label="Est. Cost (USD)"
                value={`$${Number(summary.total_cost_usd).toFixed(4)}`}
                icon={<Coins className="h-5 w-5" />}
                tone="warning"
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
                          <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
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
                </CardHeader>
                <CardBody className="space-y-2.5">
                  {summary.by_model.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">No model usage yet.</p>
                  ) : (
                    summary.by_model.map((m) => (
                      <div
                        key={m.key}
                        className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-medium text-[var(--text-heading)]">{m.key}</p>
                          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            {m.requests} reqs · {m.input_tokens.toLocaleString()} in /{" "}
                            {m.output_tokens.toLocaleString()} out
                          </p>
                        </div>
                        <Badge tone="brand">${Number(m.estimated_cost_usd).toFixed(4)}</Badge>
                      </div>
                    ))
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
                      visibleEvents.map((ev) => (
                        <TableRow key={ev.id}>
                          <TableCell className="font-medium text-[var(--text-heading)]">
                            {ev.model_id}
                          </TableCell>
                          <TableCell>
                            <Badge tone="neutral">{ev.call_type}</Badge>
                          </TableCell>
                          <TableCell className="font-mono tabular-nums">
                            {ev.input_tokens.toLocaleString()} / {ev.output_tokens.toLocaleString()}
                          </TableCell>
                          <TableCell className="tabular-nums">{ev.latency_ms}ms</TableCell>
                          <TableCell className="font-mono tabular-nums">
                            ${Number(ev.estimated_cost_usd).toFixed(6)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardBody>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

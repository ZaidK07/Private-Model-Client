import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Coins, Cpu, Zap } from "lucide-react";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Select,
  Skeleton,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import type { UsageEvent, UsageSummary } from "@/types/api";

export function UsagePage() {
  const [days, setDays] = useState("30");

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

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">Usage & Cost Analytics</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Every chat turn, tool loop, title generation, and memory distillation logged per account.
          </p>
        </div>
        <div className="w-40">
          <Select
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
            <Card>
              <CardBody className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Total Requests</p>
                  <p className="text-2xl font-bold">{summary.total_requests.toLocaleString()}</p>
                </div>
                <Activity className="h-5 w-5 text-[var(--brand-primary)]" />
              </CardBody>
            </Card>
            <Card>
              <CardBody className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Input Tokens</p>
                  <p className="text-2xl font-bold">{summary.total_input_tokens.toLocaleString()}</p>
                </div>
                <Zap className="h-5 w-5 text-[var(--brand-primary)]" />
              </CardBody>
            </Card>
            <Card>
              <CardBody className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Output Tokens</p>
                  <p className="text-2xl font-bold">{summary.total_output_tokens.toLocaleString()}</p>
                </div>
                <Cpu className="h-5 w-5 text-[var(--accent-success)]" />
              </CardBody>
            </Card>
            <Card>
              <CardBody className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Est. Cost (USD)</p>
                  <p className="text-2xl font-bold">${Number(summary.total_cost_usd).toFixed(4)}</p>
                </div>
                <Coins className="h-5 w-5 text-[var(--accent-warning)]" />
              </CardBody>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Daily Token Volume</CardTitle>
              </CardHeader>
              <CardBody className="space-y-2.5">
                {summary.daily.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No usage recorded in this window.</p>
                ) : (
                  summary.daily.map((d) => {
                    const total = d.input_tokens + d.output_tokens;
                    const pct = Math.max(4, Math.round((total / maxDailyTokens) * 100));
                    return (
                      <div key={d.date} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-mono text-[var(--text-secondary)]">{d.date}</span>
                          <span className="text-[var(--text-muted)]">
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
                      className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">{m.key}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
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
            <CardBody className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th className="py-2 pr-3">Model</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">In / Out</th>
                    <th className="py-2 pr-3">Latency</th>
                    <th className="py-2">Est. Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr key={ev.id} className="border-b border-[var(--border-subtle)]/60">
                      <td className="py-2 pr-3 font-medium">{ev.model_id}</td>
                      <td className="py-2 pr-3">
                        <Badge tone="neutral">{ev.call_type}</Badge>
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        {ev.input_tokens} / {ev.output_tokens}
                      </td>
                      <td className="py-2 pr-3">{ev.latency_ms}ms</td>
                      <td className="py-2 font-mono">${Number(ev.estimated_cost_usd).toFixed(6)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}

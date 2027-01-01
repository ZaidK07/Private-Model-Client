import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  Brain,
  Coins,
  Cpu,
  KeyRound,
  MessageSquare,
  Pin,
  Plus,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  AgentIcon,
  Anchor,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import {
  buildProviderDisplayNameMap,
  formatModelDisplayName,
  getProviderEnabledModels,
} from "@/lib/providerModels";
import type {
  AccountMemory,
  Agent,
  Chat,
  KnowledgeDocument,
  McpServerConfig,
  ProviderConfig,
  UsageEvent,
  UsageSummary,
} from "@/types/api";

export function DashboardPage() {
  const navigate = useNavigate();
  const [days, setDays] = useState("30");

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ["usage-summary", days],
    queryFn: () => apiFetch<UsageSummary>(`/usage/summary?days=${days}`),
  });
  const { data: events = [] } = useQuery({
    queryKey: ["usage-events-dash"],
    queryFn: () => apiFetch<UsageEvent[]>("/usage/events?limit=6"),
  });
  const { data: chats = [] } = useQuery({
    queryKey: ["chats"],
    queryFn: () => apiFetch<Chat[]>("/chats"),
  });
  const { data: agents = [] } = useQuery({
    queryKey: ["agents"],
    queryFn: () => apiFetch<Agent[]>("/agents"),
  });
  const { data: providers = [] } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });
  const { data: mcpServers = [] } = useQuery({
    queryKey: ["mcp-servers"],
    queryFn: () => apiFetch<McpServerConfig[]>("/mcp"),
  });
  const { data: memory } = useQuery({
    queryKey: ["memory"],
    queryFn: () => apiFetch<AccountMemory>("/memory"),
  });
  const { data: kbDocs = [] } = useQuery({
    queryKey: ["knowledge-docs-all"],
    queryFn: () => apiFetch<KnowledgeDocument[]>("/knowledge"),
  });

  const totalTokens = (summary?.total_input_tokens ?? 0) + (summary?.total_output_tokens ?? 0);
  const inputShare =
    totalTokens > 0 ? Math.round(((summary?.total_input_tokens ?? 0) / totalTokens) * 100) : 50;
  const outputShare = totalTokens > 0 ? 100 - inputShare : 50;

  const pinnedCount = chats.filter((c) => c.is_pinned).length;
  const enabledProviders = providers.filter((p) => p.is_enabled).length;
  const totalModels = providers.reduce(
    (sum, p) => sum + getProviderEnabledModels(p).length,
    0
  );
  const totalCost = Number(summary?.total_cost_usd ?? 0);
  const avgCostPerReq =
    summary && summary.total_requests > 0 ? totalCost / summary.total_requests : 0;

  const maxDailyTokens = Math.max(
    1,
    ...(summary?.daily.map((d) => d.input_tokens + d.output_tokens) ?? [1])
  );
  const maxModelTokens = Math.max(
    1,
    ...(summary?.by_model.map((m) => m.input_tokens + m.output_tokens) ?? [1])
  );

  const citationMatches = memory?.content_md.match(/\[chat:[0-9a-fA-F-]{36}[^\]]*\]/g) ?? [];

  return (
    <div className="min-h-full bg-[var(--bg-canvas)]">
      <PageHeader
        title="Workspace Overview"
        subtitle="Real-time summary of conversations, agents, encrypted providers, and token spend."
        actions={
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
        }
      />

      <div className="p-6 space-y-5">
        {/* Sample .quick-actions row */}
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            pill={false}
            leftIcon={<Plus className="h-3.5 w-3.5 text-[var(--brand-text)]" />}
            onClick={() => navigate("/chat")}
          >
            New Conversation
          </Button>
          <Button
            variant="secondary"
            size="sm"
            pill={false}
            leftIcon={<Bot className="h-3.5 w-3.5 text-[var(--brand-text)]" />}
            onClick={() => navigate("/agents")}
          >
            Create Agent
          </Button>
          <Button
            variant="secondary"
            size="sm"
            pill={false}
            leftIcon={<KeyRound className="h-3.5 w-3.5 text-[var(--brand-text)]" />}
            onClick={() => navigate("/settings")}
          >
            Manage Providers
          </Button>
          <Button
            variant="secondary"
            size="sm"
            pill={false}
            leftIcon={<Brain className="h-3.5 w-3.5 text-[var(--brand-text)]" />}
            onClick={() => navigate("/memory")}
          >
            Living Memory
          </Button>
        </div>

        {/* Sample 4-Column .kpi-grid Cards */}
        {summaryLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-56" />
            <Skeleton className="h-56" />
            <Skeleton className="h-56" />
            <Skeleton className="h-56" />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* Card 1: Spend & Requests */}
            <Card hoverable className="flex flex-col border-t-[3px] border-t-[var(--brand-primary)]">
              <CardBody className="flex flex-1 flex-col p-4.5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h4 className="text-[14px] font-semibold text-[var(--text-heading)]">
                    Estimated Spend
                  </h4>
                  <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--kpi-blue-bg)] text-[var(--kpi-blue-fg)]">
                    <Coins className="h-4 w-4" />
                  </span>
                </div>

                <div className="text-[24px] font-bold text-[var(--text-heading)] tabular-nums leading-tight">
                  ${totalCost.toFixed(4)}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5 mb-4">
                  Across {summary?.total_requests ?? 0} model requests
                </p>

                <div className="space-y-2 text-xs mt-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Avg Cost / Req</span>
                    <strong className="font-semibold text-[var(--text-heading)] tabular-nums">
                      ${avgCostPerReq.toFixed(5)}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Models Used</span>
                    <strong className="font-semibold text-[var(--text-heading)] tabular-nums">
                      {summary?.by_model.length ?? 0}
                    </strong>
                  </div>
                </div>

                <div className="mt-4 border-t border-[var(--border-subtle)] pt-2.5 text-right">
                  <Anchor
                    external={false}
                    href="/usage"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate("/usage");
                    }}
                    className="inline-flex items-center gap-1 text-xs no-underline hover:underline"
                  >
                    View Usage <ArrowRight className="h-3 w-3" />
                  </Anchor>
                </div>
              </CardBody>
            </Card>

            {/* Card 2: Token Throughput */}
            <Card hoverable className="flex flex-col border-t-[3px] border-t-[var(--kpi-teal-bar)]">
              <CardBody className="flex flex-1 flex-col p-4.5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h4 className="text-[14px] font-semibold text-[var(--text-heading)]">
                    Token Volume
                  </h4>
                  <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--kpi-teal-bg)] text-[var(--kpi-teal-fg)]">
                    <Cpu className="h-4 w-4" />
                  </span>
                </div>

                <div className="text-[24px] font-bold text-[var(--text-heading)] tabular-nums leading-tight">
                  {totalTokens.toLocaleString()}
                </div>

                {/* Segmented Progress Bar matching .overview-summary-progress */}
                <div className="my-3 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-track)]">
                  <div className="h-full bg-[var(--kpi-blue-bar)]" style={{ width: `${inputShare}%` }} />
                  <div className="h-full bg-[var(--kpi-teal-bar)]" style={{ width: `${outputShare}%` }} />
                </div>

                <div className="space-y-2 text-xs mt-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Input Tokens</span>
                    <strong className="font-semibold text-[var(--kpi-blue-fg)] tabular-nums">
                      {(summary?.total_input_tokens ?? 0).toLocaleString()}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Output Tokens</span>
                    <strong className="font-semibold text-[var(--kpi-teal-fg)] tabular-nums">
                      {(summary?.total_output_tokens ?? 0).toLocaleString()}
                    </strong>
                  </div>
                </div>

                <div className="mt-4 border-t border-[var(--border-subtle)] pt-2.5 text-right">
                  <Anchor
                    external={false}
                    href="/usage"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate("/usage");
                    }}
                    className="inline-flex items-center gap-1 text-xs no-underline hover:underline"
                  >
                    Inspect Ledger <ArrowRight className="h-3 w-3" />
                  </Anchor>
                </div>
              </CardBody>
            </Card>

            {/* Card 3: Conversations & Agents */}
            <Card hoverable className="flex flex-col border-t-[3px] border-t-[var(--kpi-orange-bar)]">
              <CardBody className="flex flex-1 flex-col p-4.5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h4 className="text-[14px] font-semibold text-[var(--text-heading)]">
                    Conversations
                  </h4>
                  <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--kpi-orange-bg)] text-[var(--kpi-orange-fg)]">
                    <MessageSquare className="h-4 w-4" />
                  </span>
                </div>

                <div className="text-[24px] font-bold text-[var(--text-heading)] tabular-nums leading-tight">
                  {chats.length}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5 mb-4">
                  Branched &amp; memory-linked threads
                </p>

                <div className="space-y-2 text-xs mt-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Pinned Threads</span>
                    <strong className="font-semibold text-[var(--text-heading)] tabular-nums">
                      {pinnedCount}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Custom Agents</span>
                    <strong className="font-semibold text-[var(--text-heading)] tabular-nums">
                      {agents.length}
                    </strong>
                  </div>
                </div>

                <div className="mt-4 border-t border-[var(--border-subtle)] pt-2.5 text-right">
                  <Anchor
                    external={false}
                    href="/chat"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate("/chat");
                    }}
                    className="inline-flex items-center gap-1 text-xs no-underline hover:underline"
                  >
                    Open Conversations <ArrowRight className="h-3 w-3" />
                  </Anchor>
                </div>
              </CardBody>
            </Card>

            {/* Card 4: Infrastructure & Vault */}
            <Card hoverable className="flex flex-col border-t-[3px] border-t-[var(--kpi-cyan-bar)]">
              <CardBody className="flex flex-1 flex-col p-4.5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h4 className="text-[14px] font-semibold text-[var(--text-heading)]">
                    Models &amp; Knowledge
                  </h4>
                  <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--kpi-cyan-bg)] text-[var(--kpi-cyan-fg)]">
                    <KeyRound className="h-4 w-4" />
                  </span>
                </div>

                <div className="text-[24px] font-bold text-[var(--text-heading)] tabular-nums leading-tight">
                  {totalModels}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5 mb-4">
                  Available across {enabledProviders} active provider(s)
                </p>

                <div className="space-y-2 text-xs mt-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Knowledge Docs</span>
                    <strong className="font-semibold text-[var(--text-heading)] tabular-nums">
                      {kbDocs.length}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">MCP Servers</span>
                    <strong className="font-semibold text-[var(--text-heading)] tabular-nums">
                      {mcpServers.length}
                    </strong>
                  </div>
                </div>

                <div className="mt-4 border-t border-[var(--border-subtle)] pt-2.5 text-right">
                  <Anchor
                    external={false}
                    href="/settings"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate("/settings");
                    }}
                    className="inline-flex items-center gap-1 text-xs no-underline hover:underline"
                  >
                    Configure Providers <ArrowRight className="h-3 w-3" />
                  </Anchor>
                </div>
              </CardBody>
            </Card>
          </div>
        )}

        {/* Daily Token Activity (Full Width) + Memory Snapshot Strip */}
        <Card className="min-w-0">
          <CardHeader>
            <div>
              <CardTitle>Daily Token Activity</CardTitle>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Daily request throughput across the selected {days}-day window
              </p>
            </div>
            <Badge tone="brand">
              <BarChart3 className="h-3 w-3" />
              Live Metrics
            </Badge>
          </CardHeader>
          <CardBody className="space-y-3">
            {!summary?.daily.length ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                No token activity recorded in this window yet. Start a conversation to populate charts.
              </div>
            ) : (
              <div className="space-y-3">
                {summary.daily.slice(-10).map((d) => {
                  const total = d.input_tokens + d.output_tokens;
                  const pct = Math.max(4, Math.round((total / maxDailyTokens) * 100));
                  return (
                    <div key={d.date} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-mono text-[var(--text-heading)]">{d.date}</span>
                        <span className="text-[var(--text-muted)] tabular-nums">
                          {total.toLocaleString()} tok · ${Number(d.estimated_cost_usd).toFixed(4)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--bg-track)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--brand-primary)] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardBody>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Living Memory"
            value={memory ? `v${memory.version}` : "Ready"}
            icon={<Brain className="h-4.5 w-4.5" />}
            tone="success"
          />
          <StatCard
            label="Chat Citations"
            value={citationMatches.length}
            icon={<MessageSquare className="h-4.5 w-4.5" />}
            tone="brand"
          />
          <StatCard
            label="Active Providers"
            value={enabledProviders}
            icon={<KeyRound className="h-4.5 w-4.5" />}
            tone="neutral"
          />
          <StatCard
            label="MCP Servers"
            value={mcpServers.length}
            icon={<Activity className="h-4.5 w-4.5" />}
            tone="warning"
          />
        </div>

        {/* Sample 4-Column .overview-details-grid */}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* Column 1: Recent Conversations */}
          <Card className="flex flex-col h-[340px]">
            <CardHeader>
              <CardTitle>Recent Chats</CardTitle>
              <MessageSquare className="h-4 w-4 text-[var(--brand-text)]" />
            </CardHeader>
            <CardBody className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] !py-2">
              {chats.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                  No conversations yet.
                </p>
              ) : (
                chats.slice(0, 6).map((c) => (
                  <div
                    key={c.id}
                    onClick={() => navigate(`/chat/${c.id}`)}
                    className="flex items-center justify-between gap-2 py-2.5 text-xs cursor-pointer hover:text-[var(--brand-text)]"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {c.is_pinned && (
                        <Pin className="h-3 w-3 shrink-0 text-[var(--accent-success)]" />
                      )}
                      <span className="truncate font-medium text-[var(--text-heading)]">
                        {c.title}
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-placeholder)]" />
                  </div>
                ))
              )}
            </CardBody>
          </Card>

          {/* Column 2: Top Models */}
          <Card className="flex flex-col h-[340px]">
            <CardHeader>
              <CardTitle>Top Models</CardTitle>
              <Cpu className="h-4 w-4 text-[var(--kpi-teal-fg)]" />
            </CardHeader>
            <CardBody className="flex-1 overflow-y-auto space-y-3 !py-3">
              {!summary?.by_model.length ? (
                <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                  No model usage recorded yet.
                </p>
              ) : (
                summary.by_model.slice(0, 6).map((m) => {
                  const tok = m.input_tokens + m.output_tokens;
                  const pct = Math.max(6, Math.round((tok / maxModelTokens) * 100));
                  return (
                    <div key={m.key} className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          title={m.key}
                          className="truncate font-medium text-[var(--text-heading)]"
                        >
                          {formatModelDisplayName(m.key, buildProviderDisplayNameMap(providers))}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                          {m.requests} reqs
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[var(--bg-track)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--kpi-teal-bar)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </CardBody>
          </Card>

          {/* Column 3: Configured Agents */}
          <Card className="flex flex-col h-[340px]">
            <CardHeader>
              <CardTitle>Custom Agents</CardTitle>
              <Bot className="h-4 w-4 text-[var(--kpi-orange-fg)]" />
            </CardHeader>
            <CardBody className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] !py-2">
              {agents.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                  No custom agents created yet.
                </p>
              ) : (
                agents.slice(0, 6).map((a) => (
                  <div
                    key={a.id}
                    onClick={() => navigate("/agents")}
                    className="flex items-center justify-between gap-2.5 py-2.5 text-xs cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--brand-soft)] text-[var(--brand-text)]">
                        <AgentIcon name={a.avatar_emoji} className="h-3.5 w-3.5" />
                      </span>
                      <span className="truncate font-medium text-[var(--text-heading)]">
                        {a.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {a.is_default && <Badge tone="success">Primary</Badge>}
                      <Badge tone="neutral">
                        {a.enabled_tools === null ? "All" : `${a.enabled_tools.length}`}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </CardBody>
          </Card>

          {/* Column 4: Recent Activity */}
          <Card className="flex flex-col h-[340px]">
            <CardHeader>
              <CardTitle>Recent Activity</CardTitle>
              <Activity className="h-4 w-4 text-[var(--kpi-cyan-fg)]" />
            </CardHeader>
            <CardBody className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] !py-2">
              {events.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                  No recent events yet.
                </p>
              ) : (
                events.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p
                        title={ev.model_id}
                        className="truncate font-medium text-[var(--text-heading)]"
                      >
                        {formatModelDisplayName(
                          ev.model_id,
                          buildProviderDisplayNameMap(providers)
                        )}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {ev.call_type} · {ev.latency_ms}ms
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--accent-success)] font-medium">
                      ${Number(ev.estimated_cost_usd).toFixed(4)}
                    </span>
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

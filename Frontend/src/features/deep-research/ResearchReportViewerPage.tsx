import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookOpen,
  Cpu,
  DollarSign,
  Download,
  ExternalLink,
  Globe,
  Printer,
  Repeat,
  ScrollText,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/shared/MarkdownRenderer";
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Drawer,
  PageHeader,
  Skeleton,
  StatCard,
  Tabs,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import type { ResearchReportDetail, ResearchSource } from "@/types/api";
import { formatRelativeDate, formatTokens, formatUsd } from "./utils";

type ReportTab = "report" | "sources" | "blueprint";

export function ResearchReportViewerPage() {
  const { jobId } = useParams();
  const [tab, setTab] = useState<ReportTab>("report");
  const [drawerSource, setDrawerSource] = useState<ResearchSource | null>(null);

  const { data: report, isLoading, error } = useQuery({
    queryKey: ["research-report", jobId],
    queryFn: () => apiFetch<ResearchReportDetail>(`/deep-research/reports/${jobId}`),
    enabled: Boolean(jobId),
  });

  const handleDownload = () => {
    if (!report) return;
    const blob = new Blob([report.report_markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = report.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60) || "report";
    a.download = `${safeName}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-20" />
        <Skeleton className="h-[500px]" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="p-6 space-y-4">
        <Alert tone="danger" title="Report unavailable">
          {(error as Error)?.message ?? "Could not load this report."}
        </Alert>
        <Link to="/research/reports">
          <Button variant="secondary" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
            Back to Reports
          </Button>
        </Link>
      </div>
    );
  }

  const audit = report.citation_audit_json;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        title={report.title}
        subtitle={`Completed ${formatRelativeDate(report.completed_at ?? report.created_at)} · Reader: ${report.reader_model_id} · Writer: ${report.writer_model_id}`}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Link to="/research/reports">
              <Button variant="secondary" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Reports
              </Button>
            </Link>
            <Link to={`/research/logs?job_id=${report.id}`}>
              <Button variant="secondary" size="sm" leftIcon={<ScrollText className="h-3.5 w-3.5" />}>
                Logs
              </Button>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={handleDownload}
            >
              Export .md
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Printer className="h-3.5 w-3.5" />}
              onClick={() => window.print()}
            >
              Print / PDF
            </Button>
          </div>
        }
      />

      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-2.5 print:hidden">
        <Tabs
          variant="pill"
          active={tab}
          onChange={setTab}
          items={[
            { id: "report", label: "Report", icon: <BookOpen className="h-3.5 w-3.5" /> },
            { id: "sources", label: "Sources", badge: report.sources.length },
            { id: "blueprint", label: "Blueprint & Audit" },
          ]}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-5xl space-y-5">
          {audit && audit.invalid_codes.length > 0 && (
            <Alert tone="warning" title="Citation audit noticed unknown references">
              The report text referenced unknown citation code(s):{" "}
              <strong>{audit.invalid_codes.join(", ")}</strong>. Verify those claims in the Sources tab.
            </Alert>
          )}

          {tab === "report" && (
            <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
              <Card>
                <CardBody className="p-6 md:p-8">
                  <MarkdownRenderer content={report.report_markdown} />
                </CardBody>
              </Card>

              <aside className="space-y-3 print:hidden">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">Quick Citations</CardTitle>
                  </CardHeader>
                  <CardBody className="max-h-[70vh] space-y-2 overflow-y-auto">
                    {report.sources
                      .filter((s) => s.status === "filtered")
                      .map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => setDrawerSource(src)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] p-2.5 text-left transition-colors hover:border-[var(--brand-text)]/40 hover:bg-[var(--bg-subtle)] cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge tone="brand" className="text-[10px]">
                              {src.citation_code}
                            </Badge>
                            <span className="text-[10px] text-[var(--text-muted)]">
                              {(src.relevance_score * 100).toFixed(0)}%
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs font-medium text-[var(--text-primary)]">
                            {src.title || src.domain}
                          </p>
                          <p className="truncate text-[10px] text-[var(--text-muted)]">
                            {src.domain}
                          </p>
                        </button>
                      ))}
                  </CardBody>
                </Card>
              </aside>
            </div>
          )}

          {tab === "sources" && (
            <div className="space-y-3">
              {report.sources.map((src) => (
                <Card key={src.id}>
                  <CardBody className="space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="brand">{src.citation_code}</Badge>
                          <Badge
                            tone={
                              src.status === "filtered"
                                ? "success"
                                : src.status === "failed"
                                  ? "danger"
                                  : "neutral"
                            }
                          >
                            {src.status}
                          </Badge>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            round {src.gap_round} · relevance {(src.relevance_score * 100).toFixed(0)}%
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-[var(--text-heading)]">
                          {src.title || src.domain || src.url}
                        </p>
                        <Anchor
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs"
                        >
                          {src.url}
                          <ExternalLink className="h-3 w-3" />
                        </Anchor>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => setDrawerSource(src)}>
                        View Notes ({src.extracted_notes_json.length})
                      </Button>
                    </div>
                    {src.error_message && (
                      <p className="text-xs text-[var(--accent-danger)]">{src.error_message}</p>
                    )}
                  </CardBody>
                </Card>
              ))}
            </div>
          )}

          {tab === "blueprint" && (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-4">
                <StatCard
                  label="Sources Cited"
                  value={`${report.cited_count} / ${report.source_count}`}
                  icon={<Globe className="h-4 w-4" />}
                  tone="brand"
                />
                <StatCard
                  label="Gap Loops Used"
                  value={`${report.gap_round} / ${report.max_gap_rounds}`}
                  icon={<Repeat className="h-4 w-4" />}
                  tone="warning"
                />
                <StatCard
                  label="Total Tokens"
                  value={formatTokens(
                    report.reader_input_tokens +
                      report.reader_output_tokens +
                      report.writer_input_tokens +
                      report.writer_output_tokens
                  )}
                  hint={`Reader ${formatTokens(report.reader_input_tokens + report.reader_output_tokens)} · Writer ${formatTokens(report.writer_input_tokens + report.writer_output_tokens)}`}
                  icon={<Cpu className="h-4 w-4" />}
                  tone="neutral"
                />
                <StatCard
                  label="Estimated Cost"
                  value={formatUsd(report.estimated_cost_usd)}
                  icon={<DollarSign className="h-4 w-4" />}
                  tone="success"
                />
              </div>

              {report.blueprint_json && (
                <Card>
                  <CardHeader>
                    <CardTitle>Finalized Blueprint</CardTitle>
                  </CardHeader>
                  <CardBody className="space-y-3 text-xs">
                    <p className="text-[var(--text-secondary)]">{report.blueprint_json.objective}</p>
                    <div className="space-y-2">
                      {report.blueprint_json.sections.map((sec) => (
                        <div
                          key={sec.id}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
                        >
                          <p className="font-semibold text-[var(--text-primary)]">{sec.heading}</p>
                          {sec.description && (
                            <p className="mt-0.5 text-[var(--text-secondary)]">{sec.description}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </CardBody>
                </Card>
              )}

              {audit && (
                <Card>
                  <CardHeader>
                    <CardTitle>Citation Audit</CardTitle>
                  </CardHeader>
                  <CardBody className="space-y-2 text-xs">
                    <p>
                      <strong>Cited ({audit.cited_codes.length}):</strong>{" "}
                      {audit.cited_codes.join(", ") || "None"}
                    </p>
                    <p>
                      <strong>Uncited ({audit.uncited_codes.length}):</strong>{" "}
                      {audit.uncited_codes.join(", ") || "None"}
                    </p>
                    <p>
                      <strong>Invalid ({audit.invalid_codes.length}):</strong>{" "}
                      {audit.invalid_codes.join(", ") || "None"}
                    </p>
                  </CardBody>
                </Card>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Sources Detail Drawer */}
      <Drawer
        open={Boolean(drawerSource)}
        onClose={() => setDrawerSource(null)}
        title={
          drawerSource
            ? `[${drawerSource.citation_code}] ${drawerSource.title || drawerSource.domain}`
            : ""
        }
        subtitle={drawerSource?.url}
        headerActions={
          drawerSource && (
            <Anchor href={drawerSource.url} target="_blank" rel="noreferrer">
              <Button variant="secondary" size="sm" leftIcon={<ExternalLink className="h-3.5 w-3.5" />}>
                Open
              </Button>
            </Anchor>
          )
        }
      >
        {drawerSource && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone="brand">{drawerSource.citation_code}</Badge>
              <Badge tone={drawerSource.status === "filtered" ? "success" : "neutral"}>
                {drawerSource.status}
              </Badge>
              <Badge tone="neutral">Round {drawerSource.gap_round}</Badge>
              <Badge tone="neutral">
                Relevance {(drawerSource.relevance_score * 100).toFixed(0)}%
              </Badge>
            </div>
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Reader-Distilled Notes ({drawerSource.extracted_notes_json.length})
              </h3>
              {drawerSource.extracted_notes_json.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No extracted notes for this source.</p>
              ) : (
                drawerSource.extracted_notes_json.map((note, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-xs space-y-1"
                  >
                    <p className="font-medium text-[var(--text-primary)]">{note.claim}</p>
                    {note.quote && (
                      <blockquote className="border-l-2 border-[var(--brand-text)]/40 pl-2.5 italic text-[var(--text-secondary)]">
                        "{note.quote}"
                      </blockquote>
                    )}
                    <p className="text-[10px] text-[var(--text-muted)]">
                      {note.section_hint ? `${note.section_hint} · ` : ""}
                      {note.date && note.date !== "unknown" ? `Date: ${note.date} · ` : ""}
                      Relevance {(note.relevance * 100).toFixed(0)}%
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}

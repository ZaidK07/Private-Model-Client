import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus, Search, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  Skeleton,
  toast,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import type { ResearchReportSummary } from "@/types/api";
import { formatRelativeDate, formatTokens, formatUsd } from "./utils";

export function ResearchReportsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ResearchReportSummary | null>(null);

  const { data: reports = [], isLoading } = useQuery({
    queryKey: ["research-reports", search],
    queryFn: () => {
      const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : "";
      return apiFetch<ResearchReportSummary[]>(`/deep-research/reports${qs}`);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/deep-research/jobs/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ["research-reports"] });
      qc.invalidateQueries({ queryKey: ["research-jobs"] });
      toast.success("Report deleted.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        title="Deep Research Reports"
        subtitle="Browse, search, and read every completed research report with pinned citations and full trace."
        actions={
          <Link to="/research">
            <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
              New Research Job
            </Button>
          </Link>
        }
      />

      <div className="flex-1 overflow-y-auto p-6">
        <div className="w-full space-y-5">
          <div className="max-w-md">
            <Input
              placeholder="Search reports by title, topic, or summary..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftAdornment={<Search className="h-4 w-4" />}
            />
          </div>

          {isLoading ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-44" />
              <Skeleton className="h-44" />
            </div>
          ) : reports.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-8 w-8" />}
              title="No reports yet"
              description="Create a Deep Research job, approve its blueprint, and completed reports will appear here."
              action={
                <Link to="/research">
                  <Button>Start Research Job</Button>
                </Link>
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {reports.map((report) => (
                <Card
                  key={report.id}
                  className="transition-colors hover:border-[var(--brand-text)]/40"
                >
                  <CardBody className="flex h-full flex-col gap-3 p-5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/research/reports/${report.id}`)}
                        className="text-left text-base font-semibold text-[var(--text-heading)] hover:text-[var(--brand-text)] cursor-pointer line-clamp-2"
                      >
                        {report.title}
                      </button>
                      <IconButton
                        label="Delete report"
                        size="sm"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => setDeleteTarget(report)}
                      />
                    </div>

                    <p className="line-clamp-3 flex-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {report.report_summary || report.prompt}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="success">{report.cited_count} cited</Badge>
                      <Badge tone="neutral">{report.source_count} sources</Badge>
                      <Badge tone="brand">{report.gap_round} gap loops</Badge>
                      <Badge tone="neutral">{formatUsd(report.estimated_cost_usd)}</Badge>
                    </div>

                    <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-muted)]">
                      <span>
                        {formatRelativeDate(report.completed_at ?? report.created_at)} ·{" "}
                        {formatTokens(
                          report.reader_input_tokens +
                            report.reader_output_tokens +
                            report.writer_input_tokens +
                            report.writer_output_tokens
                        )}{" "}
                        tok
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => navigate(`/research/reports/${report.id}`)}
                      >
                        Read Report
                      </Button>
                    </div>
                  </CardBody>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        loading={deleteMutation.isPending}
        title="Delete Report"
        description={`Delete "${deleteTarget?.title ?? ""}" and its job history/logs?`}
        confirmLabel="Delete Report"
      />
    </div>
  );
}

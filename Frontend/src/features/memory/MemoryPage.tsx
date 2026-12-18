import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Brain, ExternalLink, Save, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  PageHeader,
  Skeleton,
  SummaryCard,
  Tabs,
  Textarea,
  toast,
} from "@/components/ui";
import { MarkdownRenderer } from "@/components/shared/MarkdownRenderer";
import { apiFetch } from "@/lib/api";
import type { AccountMemory, KnowledgeDocument, KnowledgeSearchHit } from "@/types/api";

const CHAT_CITATION_RE = /\[chat:([0-9a-fA-F-]{36})([^\]]*)\]/g;

export function MemoryPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"memory" | "knowledge">("memory");
  const [draft, setDraft] = useState("");
  const [previewMode, setPreviewMode] = useState(false);

  const [ragQuery, setRagQuery] = useState("");
  const [ragHits, setRagHits] = useState<KnowledgeSearchHit[]>([]);

  const { data: memory, isLoading } = useQuery({
    queryKey: ["memory"],
    queryFn: () => apiFetch<AccountMemory>("/memory"),
  });

  const { data: docs = [] } = useQuery({
    queryKey: ["knowledge-docs-all"],
    queryFn: () => apiFetch<KnowledgeDocument[]>("/knowledge"),
  });

  useEffect(() => {
    if (memory) setDraft(memory.content_md);
  }, [memory]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<AccountMemory>("/memory", {
        method: "PUT",
        body: JSON.stringify({ content_md: draft }),
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["memory"], updated);
      toast.success("Living memory saved", `Version ${updated.version}`);
    },
  });

  const searchKnowledge = async () => {
    if (!ragQuery.trim()) return;
    const hits = await apiFetch<KnowledgeSearchHit[]>("/knowledge/search", {
      method: "POST",
      body: JSON.stringify({ query: ragQuery, top_k: 6 }),
    });
    setRagHits(hits);
  };

  const citations = Array.from(draft.matchAll(CHAT_CITATION_RE)).map((m) => ({
    chatId: m[1],
    label: m[0],
  }));

  return (
    <div className="min-h-full bg-[var(--bg-canvas)]">
      {/* Sample .inner-top-bar Header with Inline Underline Tabs */}
      <PageHeader
        title="Memory & Knowledge"
        tabs={
          <Tabs
            variant="underline"
            active={tab}
            onChange={setTab}
            items={[
              { id: "memory", label: "Living Memory", icon: <Brain className="h-3.5 w-3.5" /> },
              {
                id: "knowledge",
                label: "Knowledge Index",
                badge: docs.length,
                icon: <BookOpen className="h-3.5 w-3.5" />,
              },
            ]}
          />
        }
        actions={
          tab === "memory" ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => setPreviewMode((v) => !v)}>
                {previewMode ? "Edit Markdown" : "Preview"}
              </Button>
              <Button
                size="sm"
                leftIcon={<Save className="h-3.5 w-3.5" />}
                loading={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                Save Memory
              </Button>
            </>
          ) : undefined
        }
      />

      <div className="p-6">
        {tab === "memory" ? (
          <div className="grid gap-5 lg:grid-cols-[1fr_300px] items-start">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Primary Account Memory (Markdown)</CardTitle>
                  <CardDescription>
                    Automatically updated across conversations with clickable [chat:uuid] citations.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardBody>
                {isLoading ? (
                  <Skeleton className="h-80" />
                ) : previewMode ? (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-5">
                    <MarkdownRenderer content={draft} />
                  </div>
                ) : (
                  <Textarea rows={18} value={draft} onChange={(e) => setDraft(e.target.value)} />
                )}
              </CardBody>
            </Card>

            <div className="space-y-4">
              <SummaryCard
                highlightLabel="Memory Version"
                highlightValue={memory ? `v${memory.version}` : "—"}
                details={[
                  { label: "Citations", value: citations.length },
                  { label: "Characters", value: draft.length.toLocaleString() },
                  {
                    label: "Last Updated",
                    value: memory ? new Date(memory.updated_at).toLocaleDateString() : "—",
                  },
                ]}
              />

              {citations.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Referenced Conversations</CardTitle>
                  </CardHeader>
                  <CardBody className="space-y-2">
                    {citations.map((c, idx) => (
                      <Button
                        key={`${c.chatId}-${idx}`}
                        size="sm"
                        variant="secondary"
                        className="w-full justify-between"
                        rightIcon={<ExternalLink className="h-3 w-3" />}
                        onClick={() => navigate(`/chat/${c.chatId}`)}
                      >
                        <span className="truncate">{c.label}</span>
                      </Button>
                    ))}
                  </CardBody>
                </Card>
              )}
            </div>
          </div>
        ) : (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Hybrid Knowledge Search (pgvector + FTS)</CardTitle>
                <CardDescription>
                  Test Reciprocal Rank Fusion retrieval across {docs.length} indexed documents.
                </CardDescription>
              </div>
            </CardHeader>
            <CardBody className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <div className="flex-1 min-w-60">
                  <Input
                    pill
                    placeholder="Query your indexed knowledge..."
                    leftAdornment={<Search className="h-4 w-4" />}
                    value={ragQuery}
                    onChange={(e) => setRagQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && void searchKnowledge()}
                  />
                </div>
                <Button variant="brand" onClick={() => void searchKnowledge()}>
                  Search Index
                </Button>
              </div>

              {ragHits.length === 0 ? (
                <EmptyState
                  icon={<BookOpen className="h-7 w-7" />}
                  title="Search your indexed Knowledge Bases"
                  description="Upload PDF, DOCX, PPTX, CSV, XLSX, or Markdown files in Agents Studio, then query them here."
                />
              ) : (
                <div className="space-y-3">
                  {ragHits.map((hit) => (
                    <Card key={hit.chunk_id} hoverable>
                      <CardBody className="space-y-1.5 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[var(--text-heading)]">
                            {hit.document_title} (chunk #{hit.chunk_index})
                          </span>
                          <Badge tone="brand">RRF {hit.score}</Badge>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                          {hit.content}
                        </p>
                      </CardBody>
                    </Card>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}

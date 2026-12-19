import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlignLeft,
  BookOpen,
  Brain,
  Calendar,
  Database,
  ExternalLink,
  FileText,
  History,
  Layers,
  MessageSquare,
  Pencil,
  Save,
  Search,
  Sparkles,
  X,
} from "lucide-react";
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
  InnerSidebarLayout,
  Input,
  PageHeader,
  Skeleton,
  StatCard,
  Textarea,
  toast,
} from "@/components/ui";
import { MarkdownRenderer } from "@/components/shared/MarkdownRenderer";
import { apiFetch } from "@/lib/api";
import type { AccountMemory, KnowledgeDocument, KnowledgeSearchHit } from "@/types/api";

type MemoryTab = "memory" | "knowledge";

const CHAT_CITATION_RE = /\[chat:([0-9a-fA-F-]{36})([^\]]*)\]/g;

function parseCitationMeta(chatId: string, tail: string): { title: string; date?: string } {
  const titleMatch = /"([^"]+)"/.exec(tail);
  const dateMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(tail);
  return {
    title: titleMatch?.[1]?.trim() || `Conversation ${chatId.slice(0, 8)}`,
    date: dateMatch?.[1],
  };
}

export function MemoryPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<MemoryTab>("memory");
  const [draft, setDraft] = useState("");
  const [isEditing, setIsEditing] = useState(false);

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
      setIsEditing(false);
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

  const { rawCitationCount, uniqueCitations } = useMemo(() => {
    const matches = Array.from(draft.matchAll(CHAT_CITATION_RE));
    const map = new Map<string, { chatId: string; title: string; date?: string; count: number }>();
    for (const m of matches) {
      const chatId = m[1];
      const meta = parseCitationMeta(chatId, m[2] ?? "");
      const existing = map.get(chatId);
      if (existing) {
        existing.count += 1;
        if (existing.title.startsWith("Conversation ") && !meta.title.startsWith("Conversation ")) {
          existing.title = meta.title;
        }
        if (!existing.date && meta.date) {
          existing.date = meta.date;
        }
      } else {
        map.set(chatId, { chatId, title: meta.title, date: meta.date, count: 1 });
      }
    }
    return {
      rawCitationCount: matches.length,
      uniqueCitations: Array.from(map.values()),
    };
  }, [draft]);

  const handleCancelEdit = () => {
    setDraft(memory?.content_md ?? "");
    setIsEditing(false);
  };

  return (
    <InnerSidebarLayout
      title="Memory"
      active={tab}
      onChange={setTab}
      sections={[
        {
          heading: "Personal Recall",
          items: [
            {
              id: "memory",
              label: "Living Memory",
              badge: rawCitationCount > 0 ? rawCitationCount : undefined,
              icon: <Brain className="h-4 w-4" />,
            },
          ],
        },
        {
          heading: "Hybrid RAG",
          items: [
            {
              id: "knowledge",
              label: "Knowledge Index",
              badge: docs.length,
              icon: <BookOpen className="h-4 w-4" />,
            },
          ],
        },
      ]}
    >
      {tab === "memory" ? (
        <div>
          <PageHeader
            title="Living Memory"
            subtitle="Distilled Markdown memory across conversations with clickable [chat:uuid] citations."
            actions={
              isEditing ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<X className="h-3.5 w-3.5" />}
                    disabled={saveMutation.isPending}
                    onClick={handleCancelEdit}
                  >
                    Cancel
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
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Pencil className="h-3.5 w-3.5" />}
                  disabled={isLoading}
                  onClick={() => setIsEditing(true)}
                >
                  Edit Raw
                </Button>
              )
            }
          />

          <div className="p-6 space-y-5">
            {/* Minimal KPI Stat Row (Dashboard-style) */}
            {isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  label="Memory Version"
                  value={memory ? `v${memory.version}` : "—"}
                  icon={<History className="h-4.5 w-4.5" />}
                  tone="success"
                />
                <StatCard
                  label="Citations"
                  value={rawCitationCount}
                  icon={<MessageSquare className="h-4.5 w-4.5" />}
                  tone="brand"
                />
                <StatCard
                  label="Characters"
                  value={draft.length.toLocaleString()}
                  icon={<AlignLeft className="h-4.5 w-4.5" />}
                  tone="neutral"
                />
                <StatCard
                  label="Last Updated"
                  value={memory ? new Date(memory.updated_at).toLocaleDateString() : "—"}
                  icon={<Calendar className="h-4.5 w-4.5" />}
                  tone="warning"
                />
              </div>
            )}

            {/* Main Living Memory Document */}
            <Card className="min-w-0">
              <CardHeader>
                <div>
                  <CardTitle>Primary Account Memory</CardTitle>
                  <CardDescription>
                    {isEditing
                      ? "Editing raw Markdown. Changes are saved to your account memory."
                      : "Read-only preview. Updated automatically from chats and searchable by your assistants."}
                  </CardDescription>
                </div>
                <Badge tone={isEditing ? "warning" : "neutral"}>
                  {isEditing ? "Raw Edit" : "Read-only"}
                </Badge>
              </CardHeader>
              <CardBody>
                {isLoading ? (
                  <Skeleton className="h-80" />
                ) : isEditing ? (
                  <Textarea
                    rows={18}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    className="font-mono text-[13px] leading-relaxed"
                  />
                ) : draft.trim() ? (
                  <div className="px-1 py-1">
                    <MarkdownRenderer content={draft} />
                  </div>
                ) : (
                  <EmptyState
                    icon={<Brain className="h-6 w-6" />}
                    title="No memory saved yet"
                    description="Your assistants will distill preferences and key facts here automatically, or click Edit Raw to add notes."
                    action={
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<Pencil className="h-3.5 w-3.5" />}
                        onClick={() => setIsEditing(true)}
                      >
                        Add Memory Notes
                      </Button>
                    }
                  />
                )}
              </CardBody>
            </Card>

            {/* Referenced Conversations Below Main Document */}
            {uniqueCitations.length > 0 && (
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Referenced Conversations</CardTitle>
                    <CardDescription>
                      {uniqueCitations.length} unique source{" "}
                      {uniqueCitations.length === 1 ? "chat" : "chats"} · {rawCitationCount}{" "}
                      total {rawCitationCount === 1 ? "citation" : "citations"} inside your living
                      memory.
                    </CardDescription>
                  </div>
                  <Badge tone="brand">{uniqueCitations.length}</Badge>
                </CardHeader>
                <CardBody>
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {uniqueCitations.map((c) => (
                      <Button
                        key={c.chatId}
                        size="sm"
                        variant="secondary"
                        pill={false}
                        className="w-full !h-auto !justify-between !rounded-xl !border-[var(--border-subtle)] !px-3.5 !py-2.5 !text-left"
                        rightIcon={<ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />}
                        onClick={() => navigate(`/chat/${c.chatId}`)}
                      >
                        <span className="min-w-0 flex-1 pr-2">
                          <span className="block truncate text-xs font-medium text-[var(--text-heading)]">
                            {c.title}
                          </span>
                          <span className="block truncate font-mono text-[10.5px] font-normal text-[var(--text-muted)]">
                            {c.date ? `${c.date} · ` : ""}
                            {c.chatId.slice(0, 8)}
                            {c.count > 1 ? ` · ${c.count} refs` : ""}
                          </span>
                        </span>
                      </Button>
                    ))}
                  </div>
                </CardBody>
              </Card>
            )}
          </div>
        </div>
      ) : (
        <div>
          <PageHeader
            title="Knowledge Index"
            subtitle="Hybrid pgvector + PostgreSQL full-text (RRF) search across indexed documents."
            actions={
              <Button variant="secondary" size="sm" onClick={() => navigate("/agents")}>
                Manage Agent KBs
              </Button>
            }
          />

          <div className="p-6 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Indexed Files"
                value={docs.length}
                icon={<FileText className="h-4.5 w-4.5" />}
                tone="success"
              />
              <StatCard
                label="Total Chunks"
                value={docs.reduce((acc, d) => acc + d.chunk_count, 0)}
                icon={<Layers className="h-4.5 w-4.5" />}
                tone="brand"
              />
              <StatCard
                label="Search Mode"
                value="pgvector + FTS"
                icon={<Database className="h-4.5 w-4.5" />}
                tone="neutral"
              />
              <StatCard
                label="Ranking"
                value="RRF"
                icon={<Sparkles className="h-4.5 w-4.5" />}
                tone="warning"
              />
            </div>

            <Card className="min-w-0">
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

            {docs.length > 0 && (
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Indexed Documents</CardTitle>
                    <CardDescription>
                      Documents currently indexed for hybrid semantic and keyword retrieval.
                    </CardDescription>
                  </div>
                  <Badge tone="brand">{docs.length}</Badge>
                </CardHeader>
                <CardBody>
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {docs.slice(0, 12).map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5 text-xs"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--brand-text)]" />
                          <span className="truncate font-medium text-[var(--text-heading)]">
                            {doc.title}
                          </span>
                        </span>
                        <Badge tone="neutral">{doc.chunk_count}</Badge>
                      </div>
                    ))}
                  </div>
                </CardBody>
              </Card>
            )}
          </div>
        </div>
      )}
    </InnerSidebarLayout>
  );
}

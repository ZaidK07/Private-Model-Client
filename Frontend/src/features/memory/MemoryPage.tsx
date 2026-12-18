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
  Input,
  Skeleton,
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

  // Extract clickable [chat:<uuid> ...] citations
  const citations = Array.from(draft.matchAll(CHAT_CITATION_RE)).map((m) => ({
    chatId: m[1],
    label: m[0],
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">Memory & Knowledge</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Living Markdown memory distilled across conversations with chat citations, plus pgvector Knowledge search.
          </p>
        </div>
        <Tabs
          active={tab}
          onChange={setTab}
          items={[
            { id: "memory", label: "Living Memory", icon: <Brain className="h-3.5 w-3.5" /> },
            { id: "knowledge", label: "Knowledge Index", icon: <BookOpen className="h-3.5 w-3.5" /> },
          ]}
        />
      </div>

      {tab === "memory" ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Primary Account Memory (Markdown)</CardTitle>
              <CardDescription>
                {memory ? `Version ${memory.version} · Updated ${new Date(memory.updated_at).toLocaleString()}` : "Loading..."}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setPreviewMode((v) => !v)}>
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
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            {isLoading ? (
              <Skeleton className="h-72" />
            ) : previewMode ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <MarkdownRenderer content={draft} />
              </div>
            ) : (
              <Textarea rows={16} value={draft} onChange={(e) => setDraft(e.target.value)} />
            )}

            {citations.length > 0 && (
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <p className="text-xs font-semibold text-[var(--text-secondary)]">
                  Referenced Conversations
                </p>
                <div className="flex flex-wrap gap-2">
                  {citations.map((c, idx) => (
                    <Button
                      key={`${c.chatId}-${idx}`}
                      size="sm"
                      variant="secondary"
                      rightIcon={<ExternalLink className="h-3 w-3" />}
                      onClick={() => navigate(`/chat/${c.chatId}`)}
                    >
                      {c.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Hybrid Knowledge Search (pgvector + FTS)</CardTitle>
                <CardDescription>
                  Test retrieval across all indexed Knowledge Base documents ({docs.length} docs).
                </CardDescription>
              </div>
            </CardHeader>
            <CardBody className="space-y-4">
              <div className="flex gap-2">
                <Input
                  placeholder="Query your indexed knowledge..."
                  leftAdornment={<Search className="h-4 w-4" />}
                  value={ragQuery}
                  onChange={(e) => setRagQuery(e.target.value)}
                />
                <Button onClick={() => void searchKnowledge()}>Search</Button>
              </div>
              {ragHits.map((hit) => (
                <div
                  key={hit.chunk_id}
                  className="rounded-xl border border-[var(--border-subtle)] p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {hit.document_title} (chunk #{hit.chunk_index})
                    </span>
                    <Badge tone="brand">RRF {hit.score}</Badge>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">
                    {hit.content}
                  </p>
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}

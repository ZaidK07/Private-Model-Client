import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  FileCode2,
  MessageSquarePlus,
  Paperclip,
  Pin,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
} from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  FileTrigger,
  IconButton,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
  toast,
} from "@/components/ui";
import { ArtifactDrawer } from "@/components/shared/ArtifactDrawer";
import { AttachmentChip } from "@/components/shared/AttachmentChip";
import { MarkdownRenderer } from "@/components/shared/MarkdownRenderer";
import { ModelSelector } from "@/components/shared/ModelSelector";
import { ThinkingBlock } from "@/components/shared/ThinkingBlock";
import { ToolApprovalCard, type PendingApproval } from "@/components/shared/ToolApprovalCard";
import { ToolCallCard } from "@/components/shared/ToolCallCard";
import { apiFetch, authorizedFetchRaw } from "@/lib/api";
import { getProviderDefaultModel, getProviderEnabledModels } from "@/lib/providerModels";
import { streamSsePost } from "@/lib/sse";
import { useAuthStore } from "@/stores/authStore";
import type {
  Agent,
  ArtifactRecord,
  Chat,
  ChatDetail,
  ChatMessage,
  MessageAttachment,
  ProviderConfig,
  StoredFile,
  ToolCallRecord,
} from "@/types/api";

export function ChatPage() {
  const { chatId } = useParams<{ chatId?: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const account = useAuthStore((s) => s.account);

  const [searchQuery, setSearchQuery] = useState("");
  const [composerText, setComposerText] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [uploading, setUploading] = useState(false);

  const [selectedProviderId, setSelectedProviderId] = useState("");
  const [selectedModelId, setSelectedModelId] = useState("");
  const [selectedAgentId, setSelectedAgentId] = useState("");

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingThinking, setStreamingThinking] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [streamingTools, setStreamingTools] = useState<ToolCallRecord[]>([]);
  const [streamingArtifacts, setStreamingArtifacts] = useState<ArtifactRecord[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [activeArtifact, setActiveArtifact] = useState<ArtifactRecord | null>(null);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [promptOverrideDraft, setPromptOverrideDraft] = useState("");
  const [editingParentId, setEditingParentId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [deleteChatTarget, setDeleteChatTarget] = useState<Chat | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const { data: providers = [] } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });

  const { data: agents = [] } = useQuery({
    queryKey: ["agents"],
    queryFn: () => apiFetch<Agent[]>("/agents"),
  });

  const { data: chats = [], isLoading: chatsLoading } = useQuery({
    queryKey: ["chats", searchQuery],
    queryFn: () =>
      apiFetch<Chat[]>(`/chats${searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery)}` : ""}`),
  });

  const { data: chatDetail, isLoading: detailLoading } = useQuery({
    queryKey: ["chat", chatId],
    queryFn: () => apiFetch<ChatDetail>(`/chats/${chatId}`),
    enabled: Boolean(chatId),
  });

  // Initialize default provider, model & agent selection
  useEffect(() => {
    if (chatDetail?.chat.agent_id !== undefined) {
      setSelectedAgentId(chatDetail.chat.agent_id ?? "");
    }
    if (chatDetail?.chat.provider_id && chatDetail?.chat.model_id) {
      setSelectedProviderId(chatDetail.chat.provider_id);
      setSelectedModelId(chatDetail.chat.model_id);
      return;
    }
    if (providers.length > 0) {
      const enabledProviders = providers.filter(
        (p) => p.is_enabled && getProviderEnabledModels(p).length > 0
      );
      const currentValid = enabledProviders.some(
        (p) =>
          p.id === selectedProviderId &&
          getProviderEnabledModels(p).includes(selectedModelId)
      );
      if (!currentValid) {
        const def =
          enabledProviders.find((p) => p.is_default) ?? enabledProviders[0];
        const defModel = def ? getProviderDefaultModel(def) : "";
        if (def && defModel) {
          setSelectedProviderId(def.id);
          setSelectedModelId(defModel);
        } else {
          setSelectedProviderId("");
          setSelectedModelId("");
        }
      }
    }
  }, [chatDetail, providers, selectedProviderId, selectedModelId]);

  useEffect(() => {
    setPromptOverrideDraft(chatDetail?.chat.system_prompt_override ?? "");
  }, [chatDetail?.chat.id, chatDetail?.chat.system_prompt_override]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatDetail?.messages.length, streamingText, streamingThinking]);

  const deleteChatMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/chats/${id}`, { method: "DELETE" }),
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["chats"] });
      setDeleteChatTarget(null);
      if (chatId === id) navigate("/chat");
    },
  });

  const pinChatMutation = useMutation({
    mutationFn: ({ id, is_pinned }: { id: string; is_pinned: boolean }) =>
      apiFetch<Chat>(`/chats/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_pinned }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chats"] }),
  });

  const savePromptMutation = useMutation({
    mutationFn: async () => {
      if (!chatId) return;
      await apiFetch(`/chats/${chatId}`, {
        method: "PATCH",
        body: JSON.stringify({ system_prompt_override: promptOverrideDraft || null }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["chat", chatId] });
      setPromptModalOpen(false);
      toast.success("Chat instructions updated");
    },
  });

  const branchMutation = useMutation({
    mutationFn: (messageId: string) =>
      apiFetch<ChatDetail>(`/chats/${chatId}/branch`, {
        method: "POST",
        body: JSON.stringify({ message_id: messageId }),
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["chat", chatId], updated);
    },
  });

  const handleUploadFiles = async (fileList: FileList) => {
    setUploading(true);
    try {
      for (const file of Array.from(fileList)) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await authorizedFetchRaw("/files/upload?category=upload", {
          method: "POST",
          body: fd,
        });
        if (!res.ok) throw new Error(`Failed to upload ${file.name}`);
        const saved = (await res.json()) as StoredFile;
        setPendingAttachments((prev) => [
          ...prev,
          {
            file_id: saved.id,
            filename: saved.filename,
            content_type: saved.content_type,
            category: saved.category,
          },
        ]);
      }
    } catch (err) {
      toast.error("Upload failed", err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const runStream = async (opts: {
    targetChatId: string;
    content?: string;
    parentId?: string | null;
    regenerateFromMessageId?: string;
    attachmentIds?: string[];
  }) => {
    setIsStreaming(true);
    setStreamingThinking("");
    setStreamingText("");
    setStreamingTools([]);
    setStreamingArtifacts([]);
    setPendingApproval(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamSsePost(
        `/chats/${opts.targetChatId}/messages/stream`,
        {
          content: opts.content ?? "",
          parent_id: opts.parentId ?? undefined,
          regenerate_from_message_id: opts.regenerateFromMessageId,
          attachment_file_ids: opts.attachmentIds ?? [],
          provider_id: selectedProviderId || undefined,
          model_id: selectedModelId || undefined,
          agent_id: selectedAgentId || undefined,
        },
        (evt) => {
          if (evt.event === "thinking_delta") {
            setStreamingThinking((p) => p + String(evt.data.delta ?? ""));
          } else if (evt.event === "text_delta") {
            setStreamingText((p) => p + String(evt.data.delta ?? ""));
          } else if (evt.event === "tool_call_started") {
            setStreamingTools((p) => [
              ...p,
              {
                id: String(evt.data.id ?? crypto.randomUUID()),
                name: String(evt.data.name ?? "tool"),
                args: (evt.data.args as Record<string, unknown>) ?? {},
                status: "running",
              },
            ]);
          } else if (evt.event === "tool_call_result") {
            const id = String(evt.data.id ?? "");
            setStreamingTools((p) =>
              p.map((t) =>
                t.id === id
                  ? {
                      ...t,
                      status: (evt.data.status as ToolCallRecord["status"]) ?? "completed",
                      output: String(evt.data.output ?? ""),
                      duration_ms: Number(evt.data.duration_ms ?? 0),
                    }
                  : t
              )
            );
          } else if (evt.event === "artifact_created") {
            const art = evt.data as unknown as ArtifactRecord;
            setStreamingArtifacts((p) => [...p, art]);
            setActiveArtifact(art);
          } else if (evt.event === "approval_required") {
            setPendingApproval(evt.data as unknown as PendingApproval);
          } else if (evt.event === "error") {
            toast.error("Model stream error", String(evt.data.detail ?? "Unknown error"));
          }
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        toast.error("Streaming failed", err instanceof Error ? err.message : undefined);
      }
    } finally {
      setIsStreaming(false);
      setStreamingThinking("");
      setStreamingText("");
      setStreamingTools([]);
      setStreamingArtifacts([]);
      abortRef.current = null;
      qc.invalidateQueries({ queryKey: ["chat", opts.targetChatId] });
      qc.invalidateQueries({ queryKey: ["chats"] });
    }
  };

  const handleApprovalDecision = async (approved: boolean) => {
    if (!chatId || !pendingApproval) return;
    const approvalId = pendingApproval.approval_id;
    setPendingApproval(null);
    setIsStreaming(true);
    try {
      await streamSsePost(
        `/chats/${chatId}/approvals/${approvalId}`,
        { approved },
        (evt) => {
          if (evt.event === "thinking_delta") {
            setStreamingThinking((p) => p + String(evt.data.delta ?? ""));
          } else if (evt.event === "text_delta") {
            setStreamingText((p) => p + String(evt.data.delta ?? ""));
          } else if (evt.event === "artifact_created") {
            const art = evt.data as unknown as ArtifactRecord;
            setActiveArtifact(art);
          } else if (evt.event === "error") {
            toast.error("Approval resume failed", String(evt.data.detail ?? "Error"));
          }
        }
      );
    } finally {
      setIsStreaming(false);
      setStreamingThinking("");
      setStreamingText("");
      qc.invalidateQueries({ queryKey: ["chat", chatId] });
    }
  };

  const handleSend = async () => {
    if (isStreaming) return;
    if (!composerText.trim() && pendingAttachments.length === 0) return;

    const text = composerText;
    const attachments = pendingAttachments;
    const parentId = editingParentId;

    setComposerText("");
    setPendingAttachments([]);
    setEditingParentId(null);

    let targetChatId = chatId;
    if (!targetChatId) {
      const created = await apiFetch<Chat>("/chats", {
        method: "POST",
        body: JSON.stringify({
          provider_id: selectedProviderId || null,
          model_id: selectedModelId || null,
          agent_id: selectedAgentId || null,
        }),
      });
      targetChatId = created.id;
      navigate(`/chat/${created.id}`);
    }

    await runStream({
      targetChatId,
      content: text,
      parentId,
      attachmentIds: attachments.map((a) => a.file_id),
    });
  };

  const onComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const renderMessage = (msg: ChatMessage, idx: number, allMessages: ChatMessage[]) => {
    const isUser = msg.role === "user";
    const isLastMessage = idx === allMessages.length - 1;
    const sibIndex = msg.sibling_ids.indexOf(msg.id);
    const hasBranches = msg.sibling_ids.length > 1 && sibIndex !== -1;

    return (
      <div
        key={msg.id}
        className={`group flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
      >
        {!isUser && <Avatar name={msg.model_id ?? "AI"} size="sm" />}

        <div className={`max-w-[82%] flex flex-col gap-1.5 ${isUser ? "items-end" : "flex-1 min-w-0 items-start"}`}>
          {isUser ? (
            <>
              {msg.attachments.length > 0 && (
                <div className="flex flex-wrap justify-end gap-1.5">
                  {msg.attachments.map((att) => (
                    <AttachmentChip
                      key={att.file_id}
                      fileId={att.file_id}
                      filename={att.filename}
                      contentType={att.content_type}
                    />
                  ))}
                </div>
              )}
              <div className="rounded-2xl rounded-tr-sm bg-[var(--brand-primary)] px-4 py-2.5 text-white shadow-[var(--shadow-sm)]">
                <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.content}</p>
              </div>
            </>
          ) : (
            <>
              {msg.reasoning_content && (
                <div className="w-full">
                  <ThinkingBlock content={msg.reasoning_content} />
                </div>
              )}
              {msg.tool_calls.length > 0 && (
                <div className="w-full space-y-2">
                  {msg.tool_calls.map((tc) => (
                    <ToolCallCard key={tc.id} tool={tc} />
                  ))}
                </div>
              )}
              <div className="w-full rounded-2xl rounded-tl-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-[var(--shadow-sm)]">
                <MarkdownRenderer content={msg.content} onOpenArtifact={setActiveArtifact} />
              </div>
              {msg.artifacts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {msg.artifacts.map((art) => (
                    <Button
                      key={art.id}
                      size="sm"
                      variant="secondary"
                      leftIcon={<FileCode2 className="h-3.5 w-3.5 text-[var(--brand-primary)]" />}
                      onClick={() => setActiveArtifact(art)}
                    >
                      {art.title}
                    </Button>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Message Footer Controls & Branch Switcher */}
          <div
            className={`flex w-full items-center gap-1.5 px-1 text-[11px] text-[var(--text-muted)] ${
              isUser ? "justify-end" : "justify-between"
            }`}
          >
            {hasBranches && (
              <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 shadow-[var(--shadow-sm)]">
                <IconButton
                  label="Previous branch"
                  size="sm"
                  disabled={sibIndex <= 0}
                  onClick={() => branchMutation.mutate(msg.sibling_ids[sibIndex - 1])}
                  icon={<ChevronLeft className="h-3.5 w-3.5" />}
                  className="!h-5 !w-5"
                />
                <span className="px-1.5 font-medium tabular-nums">
                  {sibIndex + 1} / {msg.sibling_ids.length}
                </span>
                <IconButton
                  label="Next branch"
                  size="sm"
                  disabled={sibIndex >= msg.sibling_ids.length - 1}
                  onClick={() => branchMutation.mutate(msg.sibling_ids[sibIndex + 1])}
                  icon={<ChevronRight className="h-3.5 w-3.5" />}
                  className="!h-5 !w-5"
                />
              </div>
            )}

            <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
              <IconButton
                label="Copy message"
                size="sm"
                icon={
                  copiedMsgId === msg.id ? (
                    <Check className="h-3.5 w-3.5 text-[var(--accent-green)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )
                }
                onClick={async () => {
                  await navigator.clipboard.writeText(msg.content);
                  setCopiedMsgId(msg.id);
                  setTimeout(() => setCopiedMsgId(null), 1500);
                }}
              />
              {isUser && (
                <IconButton
                  label="Edit and branch"
                  size="sm"
                  icon={<Edit3 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setComposerText(msg.content);
                    setEditingParentId(msg.parent_id);
                  }}
                />
              )}
              {isUser && isLastMessage && chatId && (
                <IconButton
                  label="Retry message"
                  size="sm"
                  disabled={isStreaming}
                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                  onClick={() =>
                    void runStream({ targetChatId: chatId, regenerateFromMessageId: msg.id })
                  }
                />
              )}
              {!isUser && chatId && (
                <IconButton
                  label="Regenerate response"
                  size="sm"
                  disabled={isStreaming}
                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                  onClick={() =>
                    void runStream({ targetChatId: chatId, regenerateFromMessageId: msg.id })
                  }
                />
              )}
              {msg.output_tokens > 0 && (
                <span className="ml-1 text-[10px] text-[var(--text-placeholder)] tabular-nums">
                  {msg.input_tokens}+{msg.output_tokens} tok · {msg.latency_ms}ms
                </span>
              )}
            </div>
          </div>
        </div>

        {isUser && <Avatar name={account?.display_name ?? "Me"} size="sm" />}
      </div>
    );
  };

  const pinnedChats = chats.filter((c) => c.is_pinned);
  const recentChats = chats.filter((c) => !c.is_pinned);

  const renderChatRow = (c: Chat) => {
    const active = c.id === chatId;
    return (
      <div
        key={c.id}
        onClick={() => navigate(`/chat/${c.id}`)}
        className={`group flex items-center justify-between gap-2 px-3 py-2 text-[12.5px] cursor-pointer transition-colors border-l-[3px] ${
          active
            ? "border-l-[var(--brand-active)] bg-[rgba(10,110,189,0.06)] font-medium text-[var(--brand-active)]"
            : "border-l-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-heading)]"
        }`}
      >
        <span className="truncate flex-1">{c.title}</span>
        <div
          className="hidden group-hover:flex items-center gap-0.5 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <IconButton
            label={c.is_pinned ? "Unpin" : "Pin"}
            size="sm"
            icon={<Pin className="h-3 w-3" />}
            onClick={() => pinChatMutation.mutate({ id: c.id, is_pinned: !c.is_pinned })}
          />
          <IconButton
            label="Delete chat"
            size="sm"
            variant="danger"
            icon={<Trash2 className="h-3 w-3" />}
            onClick={() => setDeleteChatTarget(c)}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Inner Conversation List matching sample .inner-sidebar */}
      <aside className="hidden md:flex w-[264px] shrink-0 flex-col border-r border-[var(--border-inner)] bg-[var(--bg-surface)]">
        <div className="p-3.5 space-y-2.5 border-b border-[var(--border-subtle)]">
          <Button
            className="w-full"
            leftIcon={<MessageSquarePlus className="h-4 w-4" />}
            onClick={() => {
              setEditingParentId(null);
              navigate("/chat");
            }}
          >
            New Chat
          </Button>
          <Input
            pill
            placeholder="Search conversations..."
            leftAdornment={<Search className="h-3.5 w-3.5" />}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="flex-1 overflow-y-auto py-2">
          {chatsLoading ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-9" />
              <Skeleton className="h-9" />
              <Skeleton className="h-9" />
            </div>
          ) : chats.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--text-muted)]">
              No conversations yet.
            </p>
          ) : (
            <div className="space-y-3">
              {pinnedChats.length > 0 && (
                <div>
                  <p className="px-3.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-placeholder)]">
                    Pinned
                  </p>
                  {pinnedChats.map(renderChatRow)}
                </div>
              )}
              {recentChats.length > 0 && (
                <div>
                  {pinnedChats.length > 0 && (
                    <p className="px-3.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-placeholder)]">
                      Recent
                    </p>
                  )}
                  {recentChats.map(renderChatRow)}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Main Conversation Column */}
      <div className="flex flex-1 min-w-0 flex-col h-full bg-[var(--bg-canvas)]">
        {/* Sample .section-header Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-header)] bg-[var(--bg-surface)] px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <ModelSelector
              providers={providers}
              providerId={selectedProviderId}
              modelId={selectedModelId}
              onChange={(pid, mid) => {
                setSelectedProviderId(pid);
                setSelectedModelId(mid);
              }}
            />
            {agents.length > 0 && (
              <div className="min-w-44">
                <Select
                  pill
                  options={[
                    { value: "", label: "Default Assistant" },
                    ...agents.map((a) => ({
                      value: a.id,
                      label: a.name,
                    })),
                  ]}
                  value={selectedAgentId}
                  onChange={(e) => setSelectedAgentId(e.target.value)}
                />
              </div>
            )}
            {chatDetail?.chat.system_prompt_override && (
              <Badge tone="brand">Custom Prompt Active</Badge>
            )}
          </div>
          {chatId && (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              onClick={() => setPromptModalOpen(true)}
            >
              Chat Instructions
            </Button>
          )}
        </header>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto px-5 py-6">
          <div className="mx-auto max-w-3xl space-y-5">
            {chatId && detailLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-16" />
                <Skeleton className="h-28" />
              </div>
            ) : !chatId || (chatDetail?.messages.length ?? 0) === 0 ? (
              <EmptyState
                icon={<MessageSquarePlus className="h-7 w-7" />}
                title="Start a private conversation"
                description="Your messages, attachments, memory citations, and provider keys stay isolated to your account. Attach images, audio, PDFs, DOCX, PPTX, or spreadsheets."
              />
            ) : (
              chatDetail?.messages.map(renderMessage)
            )}

            {isStreaming && (
              <div className="flex gap-3 justify-start">
                <Avatar name={selectedModelId || "AI"} size="sm" />
                <div className="max-w-[82%] flex-1 min-w-0 flex flex-col gap-2">
                  {streamingThinking && <ThinkingBlock content={streamingThinking} streaming />}
                  {streamingTools.length > 0 && (
                    <div className="space-y-2">
                      {streamingTools.map((tc) => (
                        <ToolCallCard key={tc.id} tool={tc} />
                      ))}
                    </div>
                  )}
                  <div className="rounded-2xl rounded-tl-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-[var(--shadow-sm)]">
                    {streamingText ? (
                      <MarkdownRenderer content={streamingText} onOpenArtifact={setActiveArtifact} />
                    ) : (
                      <Skeleton className="h-5 w-44" />
                    )}
                  </div>
                  {streamingArtifacts.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {streamingArtifacts.map((art) => (
                        <Button
                          key={art.id}
                          size="sm"
                          variant="secondary"
                          leftIcon={
                            <FileCode2 className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                          }
                          onClick={() => setActiveArtifact(art)}
                        >
                          {art.title}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            {pendingApproval && (
              <ToolApprovalCard
                approval={pendingApproval}
                loading={isStreaming}
                onDecision={(ok) => void handleApprovalDecision(ok)}
              />
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Multimodal Composer Dock */}
        <footer className="border-t border-[var(--border-header)] bg-[var(--bg-surface)] px-5 py-3.5">
          <div className="mx-auto max-w-3xl space-y-2.5">
            {editingParentId !== null && (
              <div className="flex items-center justify-between rounded-lg bg-[var(--brand-soft)] px-3 py-1.5 text-xs text-[var(--brand-primary)]">
                <span>Editing message — sending will create a new conversation branch.</span>
                <Button size="sm" variant="ghost" onClick={() => setEditingParentId(null)}>
                  Cancel branch
                </Button>
              </div>
            )}

            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {pendingAttachments.map((att) => (
                  <AttachmentChip
                    key={att.file_id}
                    filename={att.filename}
                    contentType={att.content_type}
                    onRemove={() =>
                      setPendingAttachments((p) => p.filter((x) => x.file_id !== att.file_id))
                    }
                  />
                ))}
              </div>
            )}

            <div className="flex items-end gap-2.5">
              <FileTrigger
                multiple
                disabled={uploading || isStreaming}
                onFilesSelected={(files) => void handleUploadFiles(files)}
              >
                {(openPicker) => (
                  <IconButton
                    label="Attach files, images, or audio"
                    variant="secondary"
                    disabled={uploading || isStreaming}
                    icon={<Paperclip className="h-4 w-4" />}
                    onClick={openPicker}
                  />
                )}
              </FileTrigger>
              <div className="flex-1">
                <Textarea
                  rows={2}
                  placeholder="Ask anything... (Shift+Enter for new line)"
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  onKeyDown={onComposerKeyDown}
                />
              </div>
              {isStreaming ? (
                <Button
                  variant="danger"
                  leftIcon={<Square className="h-3.5 w-3.5" />}
                  onClick={() => abortRef.current?.abort()}
                >
                  Stop
                </Button>
              ) : (
                <Button
                  disabled={uploading || (!composerText.trim() && pendingAttachments.length === 0)}
                  leftIcon={<Send className="h-4 w-4" />}
                  onClick={() => void handleSend()}
                >
                  Send
                </Button>
              )}
            </div>
          </div>
        </footer>
      </div>

      <ArtifactDrawer artifact={activeArtifact} onClose={() => setActiveArtifact(null)} />

      <Modal
        open={promptModalOpen}
        onClose={() => setPromptModalOpen(false)}
        title="Chat System Prompt Override"
        description="Applies only to this conversation on top of your global instructions."
        footer={
          <>
            <Button variant="secondary" onClick={() => setPromptModalOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={savePromptMutation.isPending}
              onClick={() => savePromptMutation.mutate()}
            >
              Save
            </Button>
          </>
        }
      >
        <Textarea
          rows={6}
          placeholder="Optional thread-specific system instructions..."
          value={promptOverrideDraft}
          onChange={(e) => setPromptOverrideDraft(e.target.value)}
        />
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteChatTarget)}
        onClose={() => setDeleteChatTarget(null)}
        onConfirm={() => {
          if (deleteChatTarget) deleteChatMutation.mutate(deleteChatTarget.id);
        }}
        loading={deleteChatMutation.isPending}
        title="Delete Conversation"
        description={`Delete "${deleteChatTarget?.title ?? "this conversation"}" and all of its messages? This action cannot be undone.`}
        confirmLabel="Delete Chat"
      />
    </div>
  );
}

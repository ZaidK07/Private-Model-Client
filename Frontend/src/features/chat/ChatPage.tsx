import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowDown,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Edit3,
  FileCode2,
  GitBranch,
  Globe,
  MessageSquarePlus,
  Pin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Badge,
  BrandLogo,
  Button,
  ChatComposer,
  ConfirmDialog,
  IconButton,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
  ThinkingIndicator,
  toast,
} from "@/components/ui";
import { ArtifactDrawer } from "@/components/shared/ArtifactDrawer";
import { AttachmentChip } from "@/components/shared/AttachmentChip";
import { MarkdownRenderer } from "@/components/shared/MarkdownRenderer";
import { ModelSelector } from "@/components/shared/ModelSelector";
import { ToolActivityGroup } from "@/components/shared/ToolActivityGroup";
import { ToolApprovalCard, type PendingApproval } from "@/components/shared/ToolApprovalCard";
import { apiFetch, authorizedFetchRaw } from "@/lib/api";
import { getProviderDefaultModel, getProviderEnabledModels } from "@/lib/providerModels";
import { streamSsePost } from "@/lib/sse";
import { useAuthStore } from "@/stores/authStore";
import { CHAT_WIDTH_CLASSES, useUiStore } from "@/stores/uiStore";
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

const STREAM_ERROR_TITLES: Record<string, string> = {
  rate_limit: "Rate limit reached",
  quota_exceeded: "Usage quota reached",
  high_demand: "Model experiencing high demand",
  provider_unavailable: "Provider unavailable",
  context_limit: "Context limit exceeded",
  payload_too_large: "Request too large",
  invalid_api_key: "Invalid API key",
  permission_denied: "Access denied",
  model_not_found: "Model unavailable",
  safety_blocked: "Response blocked",
  timeout: "Request timed out",
  connection_error: "Connection failed",
  tool_state_error: "Tool state interrupted",
};

function getStreamErrorTitle(code: unknown): string {
  if (typeof code === "string" && STREAM_ERROR_TITLES[code]) {
    return STREAM_ERROR_TITLES[code];
  }
  return "Request failed";
}

export function ChatPage() {
  const { chatId } = useParams<{ chatId?: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const account = useAuthStore((s) => s.account);
  const chatWidth = useUiStore((s) => s.chatWidth);
  const widthClass = CHAT_WIDTH_CLASSES[chatWidth];

  const [searchQuery, setSearchQuery] = useState("");
  const [composerText, setComposerText] = useState("");
  const composerTextRef = useRef("");
  composerTextRef.current = composerText;
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [uploading, setUploading] = useState(false);

  const [selectedProviderId, setSelectedProviderId] = useState("");
  const [selectedModelId, setSelectedModelId] = useState("");
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const userPickedAgentForNewChatRef = useRef(false);
  const userPickedModelForNewChatRef = useRef(false);
  const syncedAgentChatIdRef = useRef<string | null>(null);
  const syncedModelChatIdRef = useRef<string | null>(null);
  const prevChatIdRef = useRef<string | undefined>(chatId);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingThinking, setStreamingThinking] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [streamingTools, setStreamingTools] = useState<ToolCallRecord[]>([]);
  const [streamingArtifacts, setStreamingArtifacts] = useState<ArtifactRecord[]>([]);
  const [streamingRetryNote, setStreamingRetryNote] = useState<string | null>(null);
  const [pendingUserMessage, setPendingUserMessage] = useState<{
    id: string;
    serverId?: string;
    content: string;
    attachments: MessageAttachment[];
  } | null>(null);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const titleTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      titleTimersRef.current.forEach((id) => window.clearTimeout(id));
      titleTimersRef.current = [];
    };
  }, []);

  const upsertMessageInCache = (targetChatId: string, msg: ChatMessage) => {
    qc.setQueryData<ChatDetail>(["chat", targetChatId], (prev) => {
      if (!prev) return prev;
      const existingIdx = prev.messages.findIndex((m) => m.id === msg.id);
      if (existingIdx !== -1) {
        const next = prev.messages.slice();
        next[existingIdx] = msg;
        return {
          ...prev,
          chat: { ...prev.chat, active_leaf_id: msg.id },
          messages: next,
        };
      }
      let base = prev.messages;
      if (msg.parent_id) {
        const parentIdx = base.findIndex((m) => m.id === msg.parent_id);
        if (parentIdx !== -1 && parentIdx < base.length - 1) {
          base = base.slice(0, parentIdx + 1);
        }
      } else if (base.length > 0 && msg.role === "user") {
        base = [];
      }
      return {
        ...prev,
        chat: { ...prev.chat, active_leaf_id: msg.id },
        messages: [...base, msg],
      };
    });
  };

  const scheduleTitleRefresh = (targetChatId: string) => {
    titleTimersRef.current.forEach((id) => window.clearTimeout(id));
    titleTimersRef.current = [];
    for (const delay of [1600, 4000]) {
      const timerId = window.setTimeout(() => {
        const cached = qc.getQueryData<ChatDetail>(["chat", targetChatId]);
        if (cached && cached.chat.title !== "New Chat") return;
        void apiFetch<Chat[]>("/chats")
          .then((list) => {
            qc.setQueryData<Chat[]>(["chats", ""], list);
            const updated = list.find((c) => c.id === targetChatId);
            if (updated && updated.title !== "New Chat") {
              qc.setQueryData<ChatDetail>(["chat", targetChatId], (prev) =>
                prev ? { ...prev, chat: updated } : prev
              );
            }
          })
          .catch(() => {
            // Silent background sync; sidebar refreshes on next query anyway.
          });
      }, delay);
      titleTimersRef.current.push(timerId);
    }
  };

  const [activeArtifact, setActiveArtifact] = useState<ArtifactRecord | null>(null);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [promptOverrideDraft, setPromptOverrideDraft] = useState("");
  const [editingParentId, setEditingParentId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [deleteChatTarget, setDeleteChatTarget] = useState<Chat | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);

  const firstName = account?.display_name?.trim().split(/\s+/)[0] || "there";

  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    bottomRef.current?.scrollIntoView({ behavior });
  };

  const handleStreamScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollDown(distanceFromBottom > 160);
  };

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

  const applyProviderDefaultsForNewChat = (agent: Agent | undefined) => {
    const enabledProviders = providers.filter(
      (p) => p.is_enabled && getProviderEnabledModels(p).length > 0
    );
    const agentProv = agent?.default_provider_id
      ? enabledProviders.find((p) => p.id === agent.default_provider_id)
      : undefined;
    if (agentProv) {
      const enabledModels = getProviderEnabledModels(agentProv);
      const agentModel =
        agent?.default_model_id && enabledModels.includes(agent.default_model_id)
          ? agent.default_model_id
          : getProviderDefaultModel(agentProv);
      if (agentModel) {
        setSelectedProviderId(agentProv.id);
        setSelectedModelId(agentModel);
        return true;
      }
    }
    const def = enabledProviders.find((p) => p.is_default) ?? enabledProviders[0];
    const defModel = def ? getProviderDefaultModel(def) : "";
    if (def && defModel) {
      setSelectedProviderId(def.id);
      setSelectedModelId(defModel);
    } else {
      setSelectedProviderId("");
      setSelectedModelId("");
    }
    return false;
  };

  const resetNewChatDefaults = () => {
    userPickedAgentForNewChatRef.current = false;
    userPickedModelForNewChatRef.current = false;
    syncedAgentChatIdRef.current = null;
    syncedModelChatIdRef.current = null;
    const defaultAgent = agents.find((a) => a.is_default);
    setSelectedAgentId(defaultAgent?.id ?? "");
    if (providers.length > 0) {
      applyProviderDefaultsForNewChat(defaultAgent);
    }
  };

  const handleSelectAgentForNewChat = (nextAgentId: string) => {
    userPickedAgentForNewChatRef.current = true;
    setSelectedAgentId(nextAgentId);
    if (!nextAgentId) return;
    const agent = agents.find((a) => a.id === nextAgentId);
    if (!agent?.default_provider_id) return;
    const prov = providers.find((p) => p.id === agent.default_provider_id && p.is_enabled);
    if (!prov) return;
    const enabledModels = getProviderEnabledModels(prov);
    const nextModel =
      agent.default_model_id && enabledModels.includes(agent.default_model_id)
        ? agent.default_model_id
        : getProviderDefaultModel(prov);
    if (nextModel) {
      userPickedModelForNewChatRef.current = true;
      setSelectedProviderId(prov.id);
      setSelectedModelId(nextModel);
    }
  };

  // Initialize default provider, model & agent selection
  useEffect(() => {
    const transitionedToNewChat = prevChatIdRef.current !== undefined && !chatId;
    prevChatIdRef.current = chatId;

    if (transitionedToNewChat) {
      resetNewChatDefaults();
      return;
    }

    if (chatId) {
      if (!chatDetail || chatDetail.chat.id !== chatId) return;

      if (syncedAgentChatIdRef.current !== chatId) {
        syncedAgentChatIdRef.current = chatId;
        setSelectedAgentId(chatDetail.chat.agent_id ?? "");
      }

      if (syncedModelChatIdRef.current !== chatId) {
        if (chatDetail.chat.provider_id && chatDetail.chat.model_id) {
          const enabledProviders = providers.filter(
            (p) => p.is_enabled && getProviderEnabledModels(p).length > 0
          );
          const chatModelStillEnabled =
            providers.length === 0 ||
            enabledProviders.some(
              (p) =>
                p.id === chatDetail.chat.provider_id &&
                getProviderEnabledModels(p).includes(chatDetail.chat.model_id!)
            );
          if (chatModelStillEnabled) {
            syncedModelChatIdRef.current = chatId;
            setSelectedProviderId(chatDetail.chat.provider_id);
            setSelectedModelId(chatDetail.chat.model_id);
            return;
          }
        }
        if (providers.length > 0) {
          syncedModelChatIdRef.current = chatId;
          const chatAgent = agents.find((a) => a.id === chatDetail.chat.agent_id);
          applyProviderDefaultsForNewChat(chatAgent);
        }
      }
      return;
    }

    if (!userPickedAgentForNewChatRef.current) {
      const defaultAgent = agents.find((a) => a.is_default);
      setSelectedAgentId(defaultAgent?.id ?? "");
    }

    if (providers.length > 0) {
      const enabledProviders = providers.filter(
        (p) => p.is_enabled && getProviderEnabledModels(p).length > 0
      );
      if (!userPickedModelForNewChatRef.current) {
        const defaultAgent = !userPickedAgentForNewChatRef.current
          ? agents.find((a) => a.is_default)
          : agents.find((a) => a.id === selectedAgentId);
        const agentProv = defaultAgent?.default_provider_id
          ? enabledProviders.find((p) => p.id === defaultAgent.default_provider_id)
          : undefined;
        if (agentProv) {
          const enabledModels = getProviderEnabledModels(agentProv);
          const agentModel =
            defaultAgent?.default_model_id && enabledModels.includes(defaultAgent.default_model_id)
              ? defaultAgent.default_model_id
              : getProviderDefaultModel(agentProv);
          if (agentModel) {
            setSelectedProviderId(agentProv.id);
            setSelectedModelId(agentModel);
            return;
          }
        }
      }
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
  }, [chatId, chatDetail, agents, providers, selectedProviderId, selectedModelId]);

  useEffect(() => {
    setPromptOverrideDraft(chatDetail?.chat.system_prompt_override ?? "");
  }, [chatDetail?.chat.id, chatDetail?.chat.system_prompt_override]);

  useEffect(() => {
    setShowScrollDown(false);
  }, [chatId]);

  useEffect(() => {
    if (!showScrollDown) {
      const el = scrollerRef.current;
      if (isStreaming && el) {
        el.scrollTop = el.scrollHeight;
      } else {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      }
    }
  }, [chatDetail?.messages.length, pendingUserMessage, streamingText, streamingThinking, streamingTools.length, isStreaming, showScrollDown]);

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

  const handleUploadFiles = async (fileList: FileList | File[]) => {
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

  const restorePromptOrNotify = (
    failedContent: string,
    failedAttachments?: MessageAttachment[]
  ) => {
    const trimmed = failedContent.trim();
    if (!trimmed && !(failedAttachments && failedAttachments.length > 0)) return;

    if (!composerTextRef.current.trim()) {
      setComposerText(failedContent);
      if (failedAttachments && failedAttachments.length > 0) {
        setPendingAttachments((prev) => (prev.length === 0 ? failedAttachments : prev));
      }
      return;
    }

    if (trimmed) {
      toast.info(
        "Last prompt could not complete",
        "Your input box already has a new draft, so your previous prompt wasn't overwritten.",
        {
          persistent: true,
          action: {
            label: "Copy last prompt",
            onClick: () => {
              void navigator.clipboard.writeText(failedContent);
              toast.success("Copied last prompt");
            },
          },
        }
      );
    }
  };

  const runStream = async (opts: {
    targetChatId: string;
    content?: string;
    parentId?: string | null;
    regenerateFromMessageId?: string;
    attachmentIds?: string[];
    restoreOnFailure?: {
      content: string;
      attachments?: MessageAttachment[];
    };
  }) => {
    setIsStreaming(true);
    setStreamingThinking("");
    setStreamingText("");
    setStreamingTools([]);
    setStreamingArtifacts([]);
    setStreamingRetryNote(null);
    setPendingApproval(null);

    const controller = new AbortController();
    abortRef.current = controller;
    let handledFailure = false;
    let completedViaEvent = false;
    let pausedForApproval = false;

    const finishStreamUi = () => {
      setIsStreaming(false);
      setPendingUserMessage(null);
      setStreamingThinking("");
      setStreamingText("");
      setStreamingTools([]);
      setStreamingArtifacts([]);
      setStreamingRetryNote(null);
    };

    const handleFailureRecovery = () => {
      if (handledFailure) return;
      handledFailure = true;
      const fallbackText =
        opts.restoreOnFailure?.content ??
        opts.content ??
        (opts.regenerateFromMessageId
          ? chatDetail?.messages.find((m) => {
              if (m.id === opts.regenerateFromMessageId) return m.role === "user";
              return false;
            })?.content ?? ""
          : "");
      if (fallbackText || opts.restoreOnFailure?.attachments?.length) {
        restorePromptOrNotify(fallbackText, opts.restoreOnFailure?.attachments);
      }
    };

    const reqProviderId = selectedProviderId || undefined;
    const reqModelId = selectedModelId || undefined;

    try {
      await streamSsePost(
        `/chats/${opts.targetChatId}/messages/stream`,
        {
          content: opts.content ?? "",
          parent_id: opts.parentId ?? undefined,
          regenerate_from_message_id: opts.regenerateFromMessageId,
          attachment_file_ids: opts.attachmentIds ?? [],
          provider_id: reqProviderId,
          model_id: reqModelId,
          agent_id: selectedAgentId || undefined,
        },
        (evt) => {
          if (evt.event === "run_started") {
            if (reqProviderId || reqModelId) {
              qc.setQueryData<ChatDetail>(["chat", opts.targetChatId], (prev) =>
                prev
                  ? {
                      ...prev,
                      chat: {
                        ...prev.chat,
                        ...(reqProviderId ? { provider_id: reqProviderId } : {}),
                        ...(reqModelId ? { model_id: reqModelId } : {}),
                      },
                    }
                  : prev
              );
            }
            const serverUserMsg = evt.data.user_message as ChatMessage | undefined;
            if (serverUserMsg?.id) {
              upsertMessageInCache(opts.targetChatId, serverUserMsg);
              setPendingUserMessage(null);
            } else if (evt.data.user_message_id) {
              const uid = String(evt.data.user_message_id);
              setPendingUserMessage((p) => (p ? { ...p, serverId: uid } : p));
            }
          } else if (evt.event === "thinking_delta") {
            setStreamingRetryNote(null);
            setStreamingThinking((p) => p + String(evt.data.delta ?? ""));
          } else if (evt.event === "text_delta") {
            setStreamingRetryNote(null);
            setStreamingText((p) => p + String(evt.data.delta ?? ""));
          } else if (evt.event === "retry_notice") {
            const msg = String(
              evt.data.message ??
                "Model is experiencing high demand — automatically resent your request."
            );
            setStreamingRetryNote(msg);
            toast.info("Automatically retried", msg);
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
            pausedForApproval = true;
            setPendingApproval(evt.data as unknown as PendingApproval);
          } else if (evt.event === "run_completed") {
            completedViaEvent = true;
            const savedMsg = evt.data.message as ChatMessage | undefined;
            if (savedMsg?.id) {
              upsertMessageInCache(opts.targetChatId, savedMsg);
            } else {
              void qc.invalidateQueries({ queryKey: ["chat", opts.targetChatId] });
            }
            // Unlock UI the exact instant the backend finishes committing.
            finishStreamUi();
            if (evt.data.title_pending) {
              scheduleTitleRefresh(opts.targetChatId);
            }
          } else if (evt.event === "error") {
            toast.error(
              getStreamErrorTitle(evt.data.code),
              String(evt.data.detail ?? "The model couldn't complete this request.")
            );
            handleFailureRecovery();
          }
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        toast.error("Streaming failed", err instanceof Error ? err.message : undefined);
        handleFailureRecovery();
      }
    } finally {
      abortRef.current = null;
      if (!completedViaEvent) {
        finishStreamUi();
        if (!pausedForApproval) {
          void qc.invalidateQueries({ queryKey: ["chat", opts.targetChatId] });
        }
      }
    }
  };

  const handleApprovalDecision = async (approved: boolean) => {
    if (!chatId || !pendingApproval) return;
    const targetChatId = chatId;
    const approvalId = pendingApproval.approval_id;
    let completedViaEvent = false;
    setPendingApproval(null);
    setIsStreaming(true);
    try {
      await streamSsePost(
        `/chats/${targetChatId}/approvals/${approvalId}`,
        { approved },
        (evt) => {
          if (evt.event === "run_started" && evt.data.user_message_id) {
            const uid = String(evt.data.user_message_id);
            setPendingUserMessage((p) => (p ? { ...p, serverId: uid } : p));
          } else if (evt.event === "thinking_delta") {
            setStreamingRetryNote(null);
            setStreamingThinking((p) => p + String(evt.data.delta ?? ""));
          } else if (evt.event === "text_delta") {
            setStreamingRetryNote(null);
            setStreamingText((p) => p + String(evt.data.delta ?? ""));
          } else if (evt.event === "retry_notice") {
            const msg = String(
              evt.data.message ??
                "Model is experiencing high demand — automatically resent your request."
            );
            setStreamingRetryNote(msg);
            toast.info("Automatically retried", msg);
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
          } else if (evt.event === "run_completed") {
            completedViaEvent = true;
            const savedMsg = evt.data.message as ChatMessage | undefined;
            if (savedMsg?.id) {
              upsertMessageInCache(targetChatId, savedMsg);
            } else {
              void qc.invalidateQueries({ queryKey: ["chat", targetChatId] });
            }
            setIsStreaming(false);
            setStreamingThinking("");
            setStreamingText("");
            setStreamingTools([]);
            setStreamingArtifacts([]);
            setStreamingRetryNote(null);
          } else if (evt.event === "error") {
            toast.error(
              getStreamErrorTitle(evt.data.code),
              String(evt.data.detail ?? "The model couldn't complete this request.")
            );
          }
        }
      );
    } finally {
      if (!completedViaEvent) {
        setIsStreaming(false);
        setStreamingThinking("");
        setStreamingText("");
        setStreamingTools([]);
        setStreamingArtifacts([]);
        setStreamingRetryNote(null);
        void qc.invalidateQueries({ queryKey: ["chat", targetChatId] });
      }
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
    setShowScrollDown(false);
    if (!parentId) {
      setPendingUserMessage({
        id: `optimistic-${Date.now()}`,
        content: text,
        attachments,
      });
    }

    try {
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
        qc.setQueryData<ChatDetail>(["chat", created.id], { chat: created, messages: [] });
        qc.setQueryData<Chat[]>(["chats", ""], (prev) =>
          prev ? [created, ...prev.filter((c) => c.id !== created.id)] : [created]
        );
        targetChatId = created.id;
        navigate(`/chat/${created.id}`);
      }

      await runStream({
        targetChatId,
        content: text,
        parentId,
        attachmentIds: attachments.map((a) => a.file_id),
        restoreOnFailure: { content: text, attachments },
      });
    } catch (err) {
      setPendingUserMessage(null);
      toast.error("Failed to send message", err instanceof Error ? err.message : undefined);
      restorePromptOrNotify(text, attachments);
    }
  };

  const onComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming) {
        void handleSend();
      }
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
        className={`group flex gap-3.5 ${isUser ? "justify-end" : "justify-start items-start"}`}
      >
        {!isUser && (
          <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] p-1.5">
            <BrandLogo
              variant="mark"
              strokeColor="var(--brand-text)"
              accentColor="var(--accent-success)"
              className="!h-full !w-full"
            />
          </div>
        )}

        <div
          className={`flex flex-col ${
            isUser
              ? "max-w-[78%] items-end gap-1.5"
              : "flex-1 min-w-0 items-start gap-2.5"
          }`}
        >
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
              <div className="rounded-[24px] rounded-tr-[6px] bg-[var(--user-bubble-bg)] px-4.5 py-3 text-[var(--user-bubble-fg)] shadow-[var(--shadow-sm)]">
                <p className="whitespace-pre-wrap text-[15px] leading-[1.6]">{msg.content}</p>
              </div>
            </>
          ) : (
            <>
              {(msg.reasoning_content || msg.tool_calls.length > 0) && (
                <ToolActivityGroup
                  reasoning={msg.reasoning_content ?? undefined}
                  tools={msg.tool_calls}
                />
              )}
              <div className="w-full">
                <MarkdownRenderer content={msg.content} onOpenArtifact={setActiveArtifact} />
              </div>
              {msg.artifacts.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {msg.artifacts.map((art) => (
                    <Button
                      key={art.id}
                      size="sm"
                      variant="secondary"
                      leftIcon={<FileCode2 className="h-3.5 w-3.5 text-[var(--brand-text)]" />}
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
            className={`flex w-full items-center gap-1.5 text-[11px] text-[var(--text-muted)] ${
              isUser ? "justify-end pr-1" : "justify-between pt-0.5"
            }`}
          >
            {hasBranches && (
              <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5">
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

            <div
              className={`flex items-center gap-0.5 transition-opacity ${
                isLastMessage && !isUser
                  ? "opacity-90"
                  : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
              }`}
            >
              <IconButton
                label="Copy message"
                size="sm"
                icon={
                  copiedMsgId === msg.id ? (
                    <Check className="h-3.5 w-3.5 text-[var(--accent-success)]" />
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
                <span className="ml-2 text-[11px] text-[var(--text-placeholder)] tabular-nums">
                  {(msg.input_tokens + msg.output_tokens).toLocaleString()} tok
                  {msg.latency_ms > 0
                    ? ` · ${
                        msg.latency_ms >= 1000
                          ? `${(msg.latency_ms / 1000).toFixed(1)}s`
                          : `${msg.latency_ms}ms`
                      }`
                    : ""}
                </span>
              )}
            </div>
          </div>
        </div>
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
        className={`group flex h-9 items-center justify-between gap-2 rounded-full px-3 text-[12.5px] cursor-pointer transition-colors ${
          active
            ? "bg-[var(--brand-soft)] font-medium text-[var(--brand-text)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-heading)]"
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
            className="!h-6 !w-6"
            icon={<Pin className={`h-3 w-3 ${c.is_pinned ? "fill-current text-[var(--brand-text)]" : ""}`} />}
            onClick={() => pinChatMutation.mutate({ id: c.id, is_pinned: !c.is_pinned })}
          />
          <IconButton
            label="Delete chat"
            size="sm"
            variant="danger"
            className="!h-6 !w-6"
            icon={<Trash2 className="h-3 w-3" />}
            onClick={() => setDeleteChatTarget(c)}
          />
        </div>
      </div>
    );
  };

  const STARTER_PROMPTS = [
    {
      icon: <Globe className="h-4 w-4 text-[var(--kpi-blue-fg)]" />,
      title: "Research a topic",
      prompt: "Search the web and give me a structured summary with sources about ",
    },
    {
      icon: <Code2 className="h-4 w-4 text-[var(--kpi-teal-fg)]" />,
      title: "Write & debug code",
      prompt: "Help me review, debug, and optimize this code snippet:\n\n",
    },
    {
      icon: <GitBranch className="h-4 w-4 text-[var(--kpi-orange-fg)]" />,
      title: "Create a diagram",
      prompt: "Create a clean Mermaid architecture diagram showing ",
    },
    {
      icon: <Sparkles className="h-4 w-4 text-[var(--kpi-cyan-fg)]" />,
      title: "Explain simply",
      prompt: "Explain clearly with examples and key takeaways: ",
    },
  ];

  const activeAgent = agents.find((a) => a.id === selectedAgentId);
  const activeAgentLabel = activeAgent?.name ?? "Default Assistant";

  const isEmptyChat =
    (!chatId || (chatDetail?.messages.length ?? 0) === 0) &&
    !pendingUserMessage &&
    !(chatId && detailLoading);

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Calm Gemini-style Inner Conversation Sidebar */}
      <aside className="hidden md:flex w-[264px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--chat-sidebar-bg)]">
        <div className="p-3.5 space-y-2.5">
          <Button
            className="w-full"
            leftIcon={<MessageSquarePlus className="h-4 w-4" />}
            onClick={() => {
              setEditingParentId(null);
              resetNewChatDefaults();
              navigate("/chat");
            }}
          >
            New Chat
          </Button>
          <Input
            pill
            placeholder="Search chats..."
            leftAdornment={<Search className="h-3.5 w-3.5" />}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="!h-8.5 !text-xs"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 pb-3 pt-1">
          {chatsLoading ? (
            <div className="space-y-2 p-1">
              <Skeleton className="h-8.5 rounded-full" />
              <Skeleton className="h-8.5 rounded-full" />
              <Skeleton className="h-8.5 rounded-full" />
            </div>
          ) : chats.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--text-muted)]">
              No conversations yet.
            </p>
          ) : (
            <div className="space-y-3">
              {pinnedChats.length > 0 && (
                <div className="space-y-0.5">
                  <p className="px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-placeholder)]">
                    Pinned
                  </p>
                  {pinnedChats.map(renderChatRow)}
                </div>
              )}
              {recentChats.length > 0 && (
                <div className="space-y-0.5">
                  <p className="px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-placeholder)]">
                    Recent
                  </p>
                  {recentChats.map(renderChatRow)}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Main Gemini-Style Conversation Column */}
      <div className="relative flex flex-1 min-w-0 flex-col h-full bg-[var(--chat-bg)]">
        {/* Clean Airy Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--chat-bg)]/90 px-4 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            {chatId ? (
              <Badge tone="neutral" className="!py-1 !px-3 !text-xs">
                <Bot className="h-3.5 w-3.5 text-[var(--brand-text)]" />
                <span className="truncate max-w-56">{activeAgentLabel}</span>
              </Badge>
            ) : (
              agents.length > 0 && (
                <div className="min-w-40 max-w-56">
                  <Select
                    pill
                    options={[
                      { value: "", label: "Default Assistant" },
                      ...agents.map((a) => ({
                        value: a.id,
                        label: a.is_default ? `${a.name} (Primary)` : a.name,
                      })),
                    ]}
                    value={selectedAgentId}
                    onChange={(e) => handleSelectAgentForNewChat(e.target.value)}
                    className="!h-8.5 !border-transparent !bg-transparent hover:!bg-[var(--bg-hover)] !px-3 !text-[13px] font-medium"
                  />
                </div>
              )
            )}
            {chatDetail?.chat.system_prompt_override && (
              <Badge tone="brand">Custom Prompt</Badge>
            )}
          </div>
          {chatId && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              onClick={() => setPromptModalOpen(true)}
            >
              Instructions
            </Button>
          )}
        </header>

        {/* Scrollable Message Stream */}
        <div
          ref={scrollerRef}
          onScroll={handleStreamScroll}
          className="flex-1 overflow-y-auto px-5 pt-6 pb-8"
        >
          <div className={`mx-auto ${widthClass} space-y-7 ${isEmptyChat ? "flex min-h-full flex-col justify-center pb-12" : ""}`}>
            {chatId && detailLoading && !pendingUserMessage ? (
              <div className="space-y-5">
                <Skeleton className="h-14 w-2/3 ml-auto rounded-[24px]" />
                <Skeleton className="h-28 rounded-2xl" />
              </div>
            ) : isEmptyChat ? (
              <div className="space-y-8 text-center">
                <div className="space-y-2.5">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--brand-soft)] p-2.5">
                    <BrandLogo
                      variant="mark"
                      strokeColor="var(--brand-text)"
                      accentColor="var(--accent-success)"
                      className="!h-full !w-full"
                    />
                  </div>
                  <h1 className="text-[28px] font-semibold tracking-tight text-[var(--text-heading)]">
                    Hello, {firstName}
                  </h1>
                  <p className="mx-auto max-w-md text-sm text-[var(--text-muted)]">
                    Ask anything, attach documents or images, search the web, or generate diagrams — privately isolated to your account.
                  </p>
                </div>

                <div className="mx-auto grid max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((item) => (
                    <Button
                      key={item.title}
                      variant="secondary"
                      pill={false}
                      onClick={() => setComposerText(item.prompt)}
                      className="!h-auto !justify-start !rounded-2xl !border-[var(--border-subtle)] !bg-[var(--composer-bg)] !px-4 !py-3 !text-left hover:!bg-[var(--bg-hover)]"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                          {item.icon}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[13px] font-medium text-[var(--text-heading)]">
                            {item.title}
                          </span>
                          <span className="block truncate text-[11.5px] font-normal text-[var(--text-muted)]">
                            {item.prompt.trim()}
                          </span>
                        </span>
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              chatDetail?.messages.map(renderMessage)
            )}

            {pendingUserMessage &&
              !(chatDetail?.messages ?? []).some(
                (m) => pendingUserMessage.serverId && m.id === pendingUserMessage.serverId
              ) && (
                <div className="group flex gap-3.5 justify-end">
                  <div className="max-w-[78%] flex flex-col items-end gap-1.5">
                    {pendingUserMessage.attachments.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {pendingUserMessage.attachments.map((att) => (
                          <AttachmentChip
                            key={att.file_id}
                            fileId={att.file_id}
                            filename={att.filename}
                            contentType={att.content_type}
                          />
                        ))}
                      </div>
                    )}
                    <div className="rounded-[24px] rounded-tr-[6px] bg-[var(--user-bubble-bg)] px-4.5 py-3 text-[var(--user-bubble-fg)] shadow-[var(--shadow-sm)]">
                      <p className="whitespace-pre-wrap text-[15px] leading-[1.6]">
                        {pendingUserMessage.content}
                      </p>
                    </div>
                  </div>
                </div>
              )}

            {isStreaming && (
              <div className="flex gap-3.5 justify-start items-start">
                <div className="pmc-thinking-halo mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] p-1.5">
                  <BrandLogo
                    variant="mark"
                    strokeColor="var(--brand-text)"
                    accentColor="var(--accent-success)"
                    className="!h-full !w-full"
                  />
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-2.5">
                  {(streamingThinking || streamingTools.length > 0) && (
                    <ToolActivityGroup
                      reasoning={streamingThinking}
                      tools={streamingTools}
                      streaming
                    />
                  )}
                  <div className="w-full">
                    {streamingText ? (
                      <MarkdownRenderer
                        content={streamingText}
                        onOpenArtifact={setActiveArtifact}
                        streaming
                      />
                    ) : (
                      <ThinkingIndicator
                        label={
                          streamingRetryNote
                            ? "Model busy — retrying automatically"
                            : streamingTools.some((t) => t.status === "running")
                              ? "Running tools"
                              : streamingTools.length > 0
                                ? "Writing response"
                                : "Thinking"
                        }
                        showLines={
                          !streamingThinking &&
                          !streamingTools.some((t) => t.status === "running")
                        }
                      />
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
                            <FileCode2 className="h-3.5 w-3.5 text-[var(--brand-text)]" />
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
            <div ref={bottomRef} className="h-1" />
          </div>
        </div>

        {/* Scroll-to-bottom Floating Control */}
        {showScrollDown && (
          <div className="pointer-events-none absolute inset-x-0 bottom-[132px] z-10 flex justify-center">
            <IconButton
              label="Scroll to bottom"
              variant="secondary"
              size="sm"
              icon={<ArrowDown className="h-4 w-4" />}
              onClick={() => scrollToBottom("smooth")}
              className="pointer-events-auto !h-8.5 !w-8.5 !bg-[var(--bg-elevated)] !border-[var(--border-subtle)] shadow-[var(--shadow-md)] hover:!bg-[var(--bg-hover)]"
            />
          </div>
        )}

        {/* Grounded Bottom Dock with Soft Fade Gradient */}
        <footer className="relative shrink-0 bg-[var(--chat-bg)] px-5 pt-2 pb-3">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-gradient-to-t from-[var(--chat-bg)] to-transparent"
          />
          <ChatComposer
            maxWidthClass={widthClass}
            value={composerText}
            onChange={setComposerText}
            onSend={() => void handleSend()}
            onStop={() => abortRef.current?.abort()}
            onFilesSelected={(files) => void handleUploadFiles(files)}
            onKeyDown={onComposerKeyDown}
            placeholder="Ask anything"
            isStreaming={isStreaming}
            uploading={uploading}
            canSend={Boolean(composerText.trim()) || pendingAttachments.length > 0}
            leftExtras={
              <ModelSelector
                providers={providers}
                providerId={selectedProviderId}
                modelId={selectedModelId}
                onChange={(pid, mid) => {
                  if (chatId) {
                    syncedModelChatIdRef.current = chatId;
                  } else {
                    userPickedModelForNewChatRef.current = true;
                  }
                  setSelectedProviderId(pid);
                  setSelectedModelId(mid);
                }}
              />
            }
            banner={
              editingParentId !== null ? (
                <div className="flex items-center justify-between rounded-xl bg-[var(--brand-soft)] px-3.5 py-2 text-xs text-[var(--brand-text)]">
                  <span>Editing message — sending will create a new conversation branch.</span>
                  <Button size="sm" variant="ghost" onClick={() => setEditingParentId(null)}>
                    Cancel branch
                  </Button>
                </div>
              ) : undefined
            }
            attachments={
              pendingAttachments.length > 0 ? (
                <>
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
                </>
              ) : undefined
            }
          />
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

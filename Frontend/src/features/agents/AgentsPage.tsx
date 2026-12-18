import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, FileText, MessageSquare, Plus, Trash2, Upload } from "lucide-react";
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
  IconButton,
  Input,
  Modal,
  Select,
  Skeleton,
  Switch,
  Textarea,
  toast,
} from "@/components/ui";
import { apiFetch, authorizedFetchRaw } from "@/lib/api";
import type {
  Agent,
  Chat,
  KnowledgeDocument,
  McpServerConfig,
  ProviderConfig,
  ToolInfo,
} from "@/types/api";

export function AgentsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Agent | null>(null);
  const [kbAgentId, setKbAgentId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [emoji, setEmoji] = useState("🤖");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [providerId, setProviderId] = useState("");
  const [modelId, setModelId] = useState("");
  const [temperature, setTemperature] = useState("");
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [enabledTools, setEnabledTools] = useState<string[]>([]);
  const [allToolsEnabled, setAllToolsEnabled] = useState(true);
  const [enabledMcpIds, setEnabledMcpIds] = useState<string[]>([]);

  const { data: agents = [], isLoading } = useQuery({
    queryKey: ["agents"],
    queryFn: () => apiFetch<Agent[]>("/agents"),
  });
  const { data: providers = [] } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });
  const { data: toolsCatalog = [] } = useQuery({
    queryKey: ["tools-catalog"],
    queryFn: () => apiFetch<ToolInfo[]>("/chats/tools/catalog"),
  });
  const { data: mcpServers = [] } = useQuery({
    queryKey: ["mcp-servers"],
    queryFn: () => apiFetch<McpServerConfig[]>("/mcp"),
  });
  const { data: kbDocs = [] } = useQuery({
    queryKey: ["knowledge-docs", kbAgentId],
    queryFn: () => apiFetch<KnowledgeDocument[]>(`/knowledge?agent_id=${kbAgentId}`),
    enabled: Boolean(kbAgentId),
  });

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setEmoji("🤖");
    setSystemPrompt("");
    setProviderId("");
    setModelId("");
    setTemperature("");
    setMemoryEnabled(true);
    setAllToolsEnabled(true);
    setEnabledTools(toolsCatalog.map((t) => t.name));
    setEnabledMcpIds([]);
    setModalOpen(true);
  };

  const openEdit = (agent: Agent) => {
    setEditing(agent);
    setName(agent.name);
    setDescription(agent.description ?? "");
    setEmoji(agent.avatar_emoji);
    setSystemPrompt(agent.system_prompt);
    setProviderId(agent.default_provider_id ?? "");
    setModelId(agent.default_model_id ?? "");
    setTemperature(agent.temperature !== null ? String(agent.temperature) : "");
    setMemoryEnabled(agent.memory_enabled);
    setAllToolsEnabled(agent.enabled_tools === null);
    setEnabledTools(agent.enabled_tools ?? toolsCatalog.map((t) => t.name));
    setEnabledMcpIds(agent.enabled_mcp_ids);
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name,
        description: description || null,
        avatar_emoji: emoji || "🤖",
        system_prompt: systemPrompt,
        default_provider_id: providerId || null,
        default_model_id: modelId || null,
        temperature: temperature ? Number(temperature) : null,
        memory_enabled: memoryEnabled,
        enabled_tools: allToolsEnabled ? null : enabledTools,
        enabled_mcp_ids: enabledMcpIds,
      };
      if (editing) {
        return apiFetch<Agent>(`/agents/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<Agent>("/agents", { method: "POST", body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents"] });
      setModalOpen(false);
      toast.success(editing ? "Agent updated" : "Agent created");
    },
    onError: (err) => toast.error("Failed to save agent", err instanceof Error ? err.message : undefined),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/agents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents"] });
      toast.info("Agent deleted");
    },
  });

  const startChatWithAgent = async (agent: Agent) => {
    const chat = await apiFetch<Chat>("/chats", {
      method: "POST",
      body: JSON.stringify({
        title: `Chat · ${agent.name}`,
        agent_id: agent.id,
        provider_id: agent.default_provider_id,
        model_id: agent.default_model_id,
      }),
    });
    qc.invalidateQueries({ queryKey: ["chats"] });
    navigate(`/chat/${chat.id}`);
  };

  const uploadKbFile = async (files: FileList | null) => {
    if (!files || !kbAgentId) return;
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", file);
      const res = await authorizedFetchRaw(`/knowledge/upload?agent_id=${kbAgentId}`, {
        method: "POST",
        body: fd,
      });
      if (!res.ok) {
        toast.error(`Failed to index ${file.name}`);
      } else {
        toast.success(`Indexed ${file.name}`);
      }
    }
    qc.invalidateQueries({ queryKey: ["knowledge-docs", kbAgentId] });
    if (fileRef.current) fileRef.current.value = "";
  };

  const deleteKbDoc = useMutation({
    mutationFn: (docId: string) => apiFetch(`/knowledge/${docId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["knowledge-docs", kbAgentId] }),
  });

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">Agents Studio</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Create specialized AI personas with custom instructions, tool permissions, MCP servers, and Knowledge Bases.
          </p>
        </div>
        <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
          New Agent
        </Button>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : agents.length === 0 ? (
        <EmptyState
          icon={<Bot className="h-5 w-5" />}
          title="No custom agents yet"
          description="Build reusable Agents for coding, deep web research, document analysis, or domain workflows."
          action={
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Create your first Agent
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {agents.map((a) => (
            <Card key={a.id}>
              <CardHeader>
                <div className="flex items-start gap-3 min-w-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-lg">
                    {a.avatar_emoji}
                  </span>
                  <div className="min-w-0">
                    <CardTitle className="truncate">{a.name}</CardTitle>
                    <CardDescription className="line-clamp-2">
                      {a.description || "Custom AI persona"}
                    </CardDescription>
                  </div>
                </div>
                <IconButton
                  label="Delete agent"
                  variant="danger"
                  size="sm"
                  icon={<Trash2 className="h-4 w-4" />}
                  onClick={() => deleteMutation.mutate(a.id)}
                />
              </CardHeader>
              <CardBody className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="brand">
                    {a.enabled_tools === null ? "All built-in tools" : `${a.enabled_tools.length} tools`}
                  </Badge>
                  {a.enabled_mcp_ids.length > 0 && (
                    <Badge tone="success">{a.enabled_mcp_ids.length} MCP server(s)</Badge>
                  )}
                  {a.memory_enabled && <Badge tone="neutral">Living Memory</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    size="sm"
                    leftIcon={<MessageSquare className="h-3.5 w-3.5" />}
                    onClick={() => void startChatWithAgent(a)}
                  >
                    Chat
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => openEdit(a)}>
                    Configure
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<FileText className="h-3.5 w-3.5" />}
                    onClick={() => setKbAgentId(a.id)}
                  >
                    Knowledge Base
                  </Button>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {/* Agent Create/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Configure ${editing.name}` : "Create Agent"}
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              Save Agent
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-[90px_1fr]">
            <Input label="Emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} />
            <Input
              label="Agent Name"
              required
              placeholder="e.g. Deep Research Analyst"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Input
            label="Short Description"
            placeholder="What does this agent specialize in?"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Textarea
            label="System Prompt"
            rows={5}
            placeholder="Detailed instructions, persona, output format, constraints..."
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
          />
          <div className="grid gap-3 md:grid-cols-3">
            <Select
              label="Default Provider"
              options={[
                { value: "", label: "Use account default" },
                ...providers.map((p) => ({ value: p.id, label: p.label })),
              ]}
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
            />
            <Input
              label="Default Model ID"
              placeholder="Optional model override"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
            />
            <Input
              label="Temperature (0 - 2)"
              type="number"
              step="0.1"
              min="0"
              max="2"
              placeholder="Default"
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
            />
          </div>

          <Switch
            checked={memoryEnabled}
            onChange={setMemoryEnabled}
            label="Enable Living Markdown Memory & Chat Recall"
          />

          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
            <Switch
              checked={allToolsEnabled}
              onChange={setAllToolsEnabled}
              label="Allow all built-in tools"
            />
            {!allToolsEnabled && (
              <div className="grid gap-2 sm:grid-cols-2 pt-2">
                {toolsCatalog.map((t) => {
                  const checked = enabledTools.includes(t.name);
                  return (
                    <label
                      key={t.name}
                      className="flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] p-2.5 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setEnabledTools((prev) =>
                            e.target.checked ? [...prev, t.name] : prev.filter((x) => x !== t.name)
                          )
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          {t.name}
                        </span>
                        <p className="text-[11px] text-[var(--text-muted)]">{t.description}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {mcpServers.length > 0 && (
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Attached MCP Servers
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {mcpServers.map((srv) => (
                  <label
                    key={srv.id}
                    className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-2.5 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={enabledMcpIds.includes(srv.id)}
                      onChange={(e) =>
                        setEnabledMcpIds((prev) =>
                          e.target.checked ? [...prev, srv.id] : prev.filter((x) => x !== srv.id)
                        )
                      }
                    />
                    <span className="font-medium">{srv.name}</span>
                    <Badge tone="neutral">{srv.tools.length} tools</Badge>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Knowledge Base Modal */}
      <Modal
        open={Boolean(kbAgentId)}
        onClose={() => setKbAgentId(null)}
        title="Agent Knowledge Base (pgvector + FTS)"
        description="Upload PDF, DOCX, PPTX, CSV, XLSX, or Markdown files for hybrid RAG retrieval."
      >
        <div className="space-y-4">
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void uploadKbFile(e.target.files)}
          />
          <Button
            leftIcon={<Upload className="h-4 w-4" />}
            onClick={() => fileRef.current?.click()}
          >
            Upload & Index Files
          </Button>
          <div className="space-y-2">
            {kbDocs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No files indexed for this agent yet.</p>
            ) : (
              kbDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {doc.title}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {doc.chunk_count} chunks · status: {doc.status}
                    </p>
                  </div>
                  <IconButton
                    label="Remove document"
                    size="sm"
                    variant="danger"
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={() => deleteKbDoc.mutate(doc.id)}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}

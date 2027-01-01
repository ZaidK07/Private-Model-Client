import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, FileText, MessageSquare, Plus, Search, Settings2, Star, Trash2, Upload } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  AgentIcon,
  AgentIconPicker,
  Badge,
  Button,
  Card,
  CardBody,
  CardFooter,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  FileTrigger,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Switch,
  Textarea,
  toast,
} from "@/components/ui";
import { apiFetch, authorizedFetchRaw } from "@/lib/api";
import {
  buildProviderDisplayNameMap,
  getProviderEnabledModels,
  getUniqueModelDisplayMap,
} from "@/lib/providerModels";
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

  const [filterQuery, setFilterQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Agent | null>(null);
  const [kbAgentId, setKbAgentId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Agent | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [emoji, setEmoji] = useState("bot");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [providerId, setProviderId] = useState("");
  const [modelId, setModelId] = useState("");
  const [temperature, setTemperature] = useState("");
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [isDefault, setIsDefault] = useState(false);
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
    setEmoji("bot");
    setSystemPrompt("");
    setProviderId("");
    setModelId("");
    setTemperature("");
    setMemoryEnabled(true);
    setIsDefault(false);
    setAllToolsEnabled(true);
    setEnabledTools(toolsCatalog.map((t) => t.name));
    setEnabledMcpIds([]);
    setModalOpen(true);
  };

  const openEdit = (agent: Agent) => {
    setEditing(agent);
    setName(agent.name);
    setDescription(agent.description ?? "");
    setEmoji(agent.avatar_emoji || "bot");
    setSystemPrompt(agent.system_prompt);
    setProviderId(agent.default_provider_id ?? "");
    setModelId(agent.default_model_id ?? "");
    setTemperature(agent.temperature !== null ? String(agent.temperature) : "");
    setMemoryEnabled(agent.memory_enabled);
    setIsDefault(agent.is_default);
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
        avatar_emoji: emoji || "bot",
        system_prompt: systemPrompt,
        default_provider_id: providerId || null,
        default_model_id: modelId || null,
        temperature: temperature ? Number(temperature) : null,
        memory_enabled: memoryEnabled,
        is_default: isDefault,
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
      setDeleteTarget(null);
      toast.info("Agent deleted");
    },
  });

  const setPrimaryMutation = useMutation({
    mutationFn: ({ id, is_default }: { id: string; is_default: boolean }) =>
      apiFetch<Agent>(`/agents/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_default }),
      }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["agents"] });
      toast.success(
        updated.is_default
          ? `${updated.name} set as primary agent`
          : `${updated.name} removed as primary agent`
      );
    },
    onError: (err) =>
      toast.error("Failed to update primary agent", err instanceof Error ? err.message : undefined),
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

  const uploadKbFiles = async (files: FileList) => {
    if (!kbAgentId) return;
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
  };

  const deleteKbDoc = useMutation({
    mutationFn: (docId: string) => apiFetch(`/knowledge/${docId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["knowledge-docs", kbAgentId] }),
  });

  const visibleAgents = agents.filter((a) => {
    if (!filterQuery.trim()) return true;
    const q = filterQuery.toLowerCase();
    return (
      a.name.toLowerCase().includes(q) || (a.description ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-full bg-[var(--bg-canvas)]">
      {/* Sample-matched White Sticky Section Header */}
      <PageHeader
        title="Agents"
        subtitle="Specialized AI personas with custom instructions, tool access, MCP servers, and Knowledge Bases."
        actions={
          <>
            <div className="w-60">
              <Input
                pill
                placeholder="Search agents..."
                leftAdornment={<Search className="h-3.5 w-3.5" />}
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
              />
            </div>
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Add Agent
            </Button>
          </>
        }
      />

      <div className="p-6">
        {isLoading ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
          </div>
        ) : visibleAgents.length === 0 ? (
          <EmptyState
            icon={<Bot className="h-7 w-7" />}
            title={agents.length === 0 ? "No custom agents yet" : "No matching agents"}
            description={
              agents.length === 0
                ? "Build reusable Agents for coding, deep web research, document analysis, or domain workflows."
                : "Try adjusting your search filter or create a new agent."
            }
            action={
              agents.length === 0 ? (
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                  Add Your First Agent
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {visibleAgents.map((a) => (
              <Card key={a.id} hoverable className="flex flex-col justify-between">
                <CardBody className="space-y-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-text)]">
                      <AgentIcon name={a.avatar_emoji} className="h-5 w-5" />
                    </span>
                    <div className="flex items-center gap-1">
                      <IconButton
                        label={a.is_default ? "Remove as primary agent" : "Set as primary agent"}
                        size="sm"
                        icon={
                          <Star
                            className={`h-4 w-4 ${
                              a.is_default
                                ? "fill-[var(--accent-success)] text-[var(--accent-success)]"
                                : ""
                            }`}
                          />
                        }
                        disabled={setPrimaryMutation.isPending}
                        onClick={() =>
                          setPrimaryMutation.mutate({ id: a.id, is_default: !a.is_default })
                        }
                      />
                      <IconButton
                        label="Configure agent"
                        size="sm"
                        icon={<Settings2 className="h-4 w-4" />}
                        onClick={() => openEdit(a)}
                      />
                      <IconButton
                        label="Delete agent"
                        variant="danger"
                        size="sm"
                        icon={<Trash2 className="h-4 w-4" />}
                        onClick={() => setDeleteTarget(a)}
                      />
                    </div>
                  </div>

                  <div>
                    <h3 className="truncate text-[16px] font-medium text-[var(--text-heading)]">
                      {a.name}
                    </h3>
                    <p className="mt-1 min-h-[2.5rem] line-clamp-2 text-[13px] leading-5 text-[var(--text-muted)]">
                      {a.description || "Custom AI persona configured for targeted workflows."}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {a.is_default && <Badge tone="success">Primary</Badge>}
                    <Badge tone="brand">
                      {a.enabled_tools === null
                        ? "All built-in tools"
                        : `${a.enabled_tools.length} tools`}
                    </Badge>
                    {a.enabled_mcp_ids.length > 0 && (
                      <Badge tone="success">{a.enabled_mcp_ids.length} MCP</Badge>
                    )}
                    {a.memory_enabled && <Badge tone="neutral">Living Memory</Badge>}
                  </div>
                </CardBody>

                <CardFooter className="flex items-center justify-between gap-2">
                  <Button
                    size="sm"
                    variant="brand"
                    leftIcon={<MessageSquare className="h-3.5 w-3.5" />}
                    onClick={() => void startChatWithAgent(a)}
                  >
                    Start Chat
                  </Button>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<FileText className="h-3.5 w-3.5" />}
                      onClick={() => setKbAgentId(a.id)}
                    >
                      Knowledge
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Agent Create/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Configure ${editing.name}` : "Create Agent"}
        description="Configure model overrides, custom prompt, built-in tools, and MCP servers."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              Save Agent
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-4">
            <AgentIconPicker label="Agent Icon" value={emoji} onChange={setEmoji} />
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
              onChange={(e) => {
                setProviderId(e.target.value);
                setModelId("");
              }}
            />
            <Select
              label="Default Model"
              searchable
              options={(() => {
                const selectedProv = providerId
                  ? providers.find((p) => p.id === providerId)
                  : undefined;
                const modelList = providerId
                  ? getProviderEnabledModels(
                      selectedProv ??
                        ({
                          models: [],
                          custom_models: [],
                          enabled_models: [],
                          active_models: [],
                        } as unknown as ProviderConfig)
                    )
                  : Array.from(
                      new Set(providers.filter((p) => p.is_enabled).flatMap(getProviderEnabledModels))
                    );
                const nameMap = selectedProv
                  ? selectedProv.model_display_names
                  : buildProviderDisplayNameMap(providers);
                const labels = getUniqueModelDisplayMap(modelList, nameMap);
                return [
                  { value: "", label: "Use provider default" },
                  ...modelList.map((m) => ({ value: m, label: labels[m] ?? m })),
                ];
              })()}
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
            showStateLabel
            label="Enable Living Markdown Memory & Chat Recall"
          />

          <Switch
            checked={isDefault}
            onChange={setIsDefault}
            showStateLabel
            label="Set as primary agent for new conversations"
          />

          <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
            <Switch
              checked={allToolsEnabled}
              onChange={setAllToolsEnabled}
              showStateLabel
              label="Allow all built-in tools"
            />
            {!allToolsEnabled && (
              <div className="grid gap-2 sm:grid-cols-2 pt-1">
                {toolsCatalog.map((t) => {
                  const checked = enabledTools.includes(t.name);
                  return (
                    <Checkbox
                      key={t.name}
                      card
                      checked={checked}
                      onChange={(next) =>
                        setEnabledTools((prev) =>
                          next ? [...prev, t.name] : prev.filter((x) => x !== t.name)
                        )
                      }
                      label={<span className="font-mono">{t.name}</span>}
                      description={t.description}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {mcpServers.length > 0 && (
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Attached MCP Servers
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {mcpServers.map((srv) => (
                  <Checkbox
                    key={srv.id}
                    card
                    checked={enabledMcpIds.includes(srv.id)}
                    onChange={(next) =>
                      setEnabledMcpIds((prev) =>
                        next ? [...prev, srv.id] : prev.filter((x) => x !== srv.id)
                      )
                    }
                    label={srv.name}
                    trailing={<Badge tone="neutral">{srv.tools.length} tools</Badge>}
                  />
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
          <FileTrigger multiple onFilesSelected={(files) => void uploadKbFiles(files)}>
            {(openPicker) => (
              <Button leftIcon={<Upload className="h-4 w-4" />} onClick={openPicker}>
                Upload & Index Files
              </Button>
            )}
          </FileTrigger>

          <div className="space-y-2">
            {kbDocs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No files indexed for this agent yet.
              </p>
            ) : (
              kbDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--accent-mint-bg)] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[var(--text-heading)]">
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        loading={deleteMutation.isPending}
        title="Delete Agent"
        description={`Are you sure you want to delete "${deleteTarget?.name ?? ""}"? Its persona configuration will be permanently removed.`}
        confirmLabel="Delete Agent"
      />
    </div>
  );
}

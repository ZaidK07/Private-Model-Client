import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Cpu,
  Globe,
  KeyRound,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Telescope,
  Trash2,
  UserCog,
  X,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Chip,
  ConfirmDialog,
  EmptyState,
  IconButton,
  InnerSidebarLayout,
  Input,
  Modal,
  PageHeader,
  ResourceCard,
  Select,
  Skeleton,
  StatCard,
  Switch,
  Textarea,
  toast,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import {
  cleanModelIds,
  formatModelDisplayName,
  getProviderEnabledModels,
  getUniqueModelDisplayMap,
} from "@/lib/providerModels";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore, type ChatWidthMode } from "@/stores/uiStore";
import type {
  Account,
  DeepResearchSettings,
  McpServerConfig,
  ProviderConfig,
  ProviderType,
  RefreshSession,
  ToolSettings,
} from "@/types/api";

type SettingsTab = "providers" | "tools" | "deep_research" | "mcp" | "profile" | "security";

const PROVIDER_OPTIONS: { value: ProviderType; label: string }[] = [
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Anthropic (Claude)" },
  { value: "google", label: "Google Gemini" },
  { value: "mistral", label: "Mistral AI" },
  { value: "openai_compatible", label: "OpenAI-Compatible (Ollama / OpenRouter / Groq / DeepSeek)" },
];

const SEARCH_OPTIONS = [
  { value: "duckduckgo", label: "DuckDuckGo (Zero-config built-in)" },
  { value: "tavily", label: "Tavily Search (BYOK)" },
  { value: "brave", label: "Brave Search (BYOK)" },
  { value: "serper", label: "Serper Google Search (BYOK)" },
  { value: "exa", label: "Exa AI Search (BYOK)" },
  { value: "searxng", label: "Self-hosted SearXNG" },
];

const EXTRACTOR_OPTIONS = [
  { value: "", label: "Built-in Multi-Stage (HTTP + Trafilatura + Playwright)" },
  { value: "jina", label: "Pro Fallback: Jina Reader API" },
  { value: "firecrawl", label: "Pro Fallback: Firecrawl API" },
];

export function SettingsPage() {
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get("tab");
  const validTabs: SettingsTab[] = ["providers", "tools", "deep_research", "mcp", "profile", "security"];
  const [tab, setTab] = useState<SettingsTab>(
    initialTab && validTabs.includes(initialTab as SettingsTab)
      ? (initialTab as SettingsTab)
      : "providers"
  );

  useEffect(() => {
    const t = searchParams.get("tab");
    if (t && validTabs.includes(t as SettingsTab)) {
      setTab(t as SettingsTab);
    }
  }, [searchParams]);

  const { data: providers = [] } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });

  const { data: mcpServers = [] } = useQuery({
    queryKey: ["mcp-servers"],
    queryFn: () => apiFetch<McpServerConfig[]>("/mcp"),
  });

  return (
    <InnerSidebarLayout
      title="Settings"
      active={tab}
      onChange={setTab}
      sections={[
        {
          heading: "AI & Integrations",
          items: [
            {
              id: "providers",
              label: "Model Providers",
              badge: providers.length,
              icon: <KeyRound className="h-4 w-4" />,
            },
            {
              id: "tools",
              label: "Search & Models",
              icon: <Globe className="h-4 w-4" />,
            },
            {
              id: "deep_research",
              label: "Deep Research",
              icon: <Telescope className="h-4 w-4" />,
            },
            {
              id: "mcp",
              label: "MCP Servers",
              badge: mcpServers.length,
              icon: <Plug className="h-4 w-4" />,
            },
          ],
        },
        {
          heading: "Account & Security",
          items: [
            {
              id: "profile",
              label: "Global Instructions",
              icon: <UserCog className="h-4 w-4" />,
            },
            {
              id: "security",
              label: "Password & Sessions",
              icon: <Shield className="h-4 w-4" />,
            },
          ],
        },
      ]}
    >
      {tab === "providers" && <ProvidersSection />}
      {tab === "tools" && <ToolsSettingsSection />}
      {tab === "deep_research" && <DeepResearchSettingsSection />}
      {tab === "mcp" && <McpServersSection />}
      {tab === "profile" && <ProfileSection />}
      {tab === "security" && <SecuritySection />}
    </InnerSidebarLayout>
  );
}

function ProvidersSection() {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ProviderConfig | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProviderConfig | null>(null);
  const [providerType, setProviderType] = useState<ProviderType>("openai");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [modelsText, setModelsText] = useState("");
  const [catalogModels, setCatalogModels] = useState<string[]>([]);
  const [customModels, setCustomModels] = useState<string[]>([]);
  const [customModelDraft, setCustomModelDraft] = useState("");
  const [enabledSelection, setEnabledSelection] = useState<string[]>([]);
  const [defaultModel, setDefaultModel] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [modalSyncing, setModalSyncing] = useState(false);
  const [modalDisplayNames, setModalDisplayNames] = useState<Record<string, string>>({});

  const { data: providers, isLoading } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });

  const resetModal = () => {
    setEditingProvider(null);
    setProviderType("openai");
    setLabel("");
    setApiKey("");
    setBaseUrl("");
    setModelsText("");
    setCatalogModels([]);
    setCustomModels([]);
    setCustomModelDraft("");
    setEnabledSelection([]);
    setDefaultModel("");
    setModelFilter("");
    setIsDefault(false);
    setModalDisplayNames({});
  };

  const openCreateModal = () => {
    resetModal();
    setModalOpen(true);
  };

  const openEditModal = (p: ProviderConfig) => {
    setEditingProvider(p);
    setProviderType(p.provider_type);
    setLabel(p.label);
    setApiKey("");
    setBaseUrl(p.base_url ?? "");
    setModelsText("");
    setCatalogModels([...(p.models ?? [])]);
    setCustomModels([...(p.custom_models ?? [])]);
    setCustomModelDraft("");
    setEnabledSelection([...(p.enabled_models ?? [])]);
    setDefaultModel(p.default_model ?? "");
    setModelFilter("");
    setIsDefault(p.is_default);
    setModalDisplayNames({ ...(p.model_display_names ?? {}) });
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editingProvider) {
        const body: Record<string, unknown> = {
          label: label.trim() || editingProvider.label,
          base_url: baseUrl.trim() || null,
          models: catalogModels,
          custom_models: customModels,
          enabled_models: enabledSelection,
          default_model: defaultModel.trim() || null,
          is_default: isDefault,
        };
        if (apiKey.trim()) {
          body.api_key = apiKey.trim();
        }
        return apiFetch<ProviderConfig>(`/providers/${editingProvider.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      }
      return apiFetch<ProviderConfig>("/providers", {
        method: "POST",
        body: JSON.stringify({
          provider_type: providerType,
          label: label.trim() || providerType.toUpperCase(),
          api_key: apiKey.trim() || null,
          base_url: baseUrl.trim() || null,
          models: cleanModelIds(modelsText.split(",")),
          custom_models: customModels,
          enabled_models: enabledSelection,
          default_model: defaultModel.trim() || null,
          is_default: isDefault,
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["providers"] });
      toast.success(
        editingProvider ? "Provider updated" : "Provider added",
        editingProvider
          ? "Configuration and model visibility updated."
          : "API key encrypted with AES-256-GCM."
      );
      setModalOpen(false);
      resetModal();
    },
    onError: (err) =>
      toast.error("Failed to save provider", err instanceof Error ? err.message : undefined),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, is_enabled }: { id: string; is_enabled: boolean }) =>
      apiFetch<ProviderConfig>(`/providers/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["providers"] }),
  });

  const discoverMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ models: string[]; source: string }>(`/providers/${id}/discover-models`, {
        method: "POST",
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["providers"] });
      toast.success(`Loaded ${res.models.length} models`, `Source: ${res.source}`);
    },
    onError: (err) => toast.error("Model discovery failed", err instanceof Error ? err.message : undefined),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/providers/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["providers"] });
      setDeleteTarget(null);
      toast.info("Provider removed");
    },
  });

  const allFormModels = cleanModelIds([...customModels, ...catalogModels]);
  const formDisplayMap = getUniqueModelDisplayMap(allFormModels, modalDisplayNames);
  const enabledFormModels = allFormModels.filter((m) => enabledSelection.includes(m));
  const filteredFormModels = modelFilter.trim()
    ? allFormModels.filter((m) => {
        const q = modelFilter.toLowerCase();
        return (
          m.toLowerCase().includes(q) ||
          (formDisplayMap[m] ?? "").toLowerCase().includes(q)
        );
      })
    : allFormModels;

  const handleAddCustomModel = () => {
    const entries = cleanModelIds(customModelDraft.split(","));
    if (entries.length === 0) return;
    const nextCustom = cleanModelIds([...customModels, ...entries]);
    setCustomModels(nextCustom);
    setEnabledSelection(cleanModelIds([...enabledSelection, ...entries]));
    setCustomModelDraft("");
  };

  const handleRemoveCustomModel = (modelId: string) => {
    const nextCustom = customModels.filter((m) => m !== modelId);
    setCustomModels(nextCustom);
    if (!catalogModels.includes(modelId)) {
      setEnabledSelection(enabledSelection.filter((m) => m !== modelId));
      if (defaultModel === modelId) {
        setDefaultModel("");
      }
    }
  };

  const handleToggleModel = (modelId: string, checked: boolean) => {
    const next = checked
      ? cleanModelIds([...enabledSelection, modelId])
      : enabledSelection.filter((m) => m !== modelId);
    setEnabledSelection(next);
    if (!checked && defaultModel === modelId) {
      setDefaultModel("");
    }
  };

  const handleSyncInsideModal = async () => {
    if (!editingProvider) return;
    setModalSyncing(true);
    try {
      const res = await apiFetch<{
        models: string[];
        display_names?: Record<string, string>;
        source: string;
      }>(`/providers/${editingProvider.id}/discover-models`, { method: "POST" });
      setCatalogModels(res.models);
      if (res.display_names) {
        setModalDisplayNames((prev) => ({ ...prev, ...res.display_names }));
      }
      qc.invalidateQueries({ queryKey: ["providers"] });
      toast.success(`Synced ${res.models.length} models`, `Source: ${res.source}`);
    } catch (err) {
      toast.error("Model sync failed", err instanceof Error ? err.message : undefined);
    } finally {
      setModalSyncing(false);
    }
  };

  const totalModels = (providers ?? []).reduce(
    (sum, p) => sum + getProviderEnabledModels(p).length,
    0
  );
  const enabledCount = (providers ?? []).filter((p) => p.is_enabled).length;

  return (
    <div>
      <PageHeader
        title="Model Providers"
        subtitle="Keys are encrypted per-account with AES-256-GCM and never exposed in full after saving."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreateModal}>
            Add Provider
          </Button>
        }
      />

      <div className="p-6 space-y-5">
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
              label="Enabled Models"
              value={totalModels}
              icon={<Cpu className="h-4.5 w-4.5" />}
              tone="success"
            />
            <StatCard
              label="Providers"
              value={providers?.length ?? 0}
              icon={<KeyRound className="h-4.5 w-4.5" />}
              tone="brand"
            />
            <StatCard
              label="Active"
              value={enabledCount}
              icon={<CheckCircle2 className="h-4.5 w-4.5" />}
              tone="neutral"
            />
            <StatCard
              label="Encryption"
              value="AES-256-GCM"
              icon={<ShieldCheck className="h-4.5 w-4.5" />}
              tone="warning"
            />
          </div>
        )}

        <div className="min-w-0">
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </div>
          ) : !providers?.length ? (
            <EmptyState
              icon={<KeyRound className="h-7 w-7" />}
              title="No model providers configured"
              description="Add an OpenAI, Anthropic, Gemini, Mistral, or OpenAI-compatible key to start chatting."
              action={
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreateModal}>
                  Add Your First Provider
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {providers.map((p) => {
                const activeModels = getProviderEnabledModels(p);
                const labelMap = getUniqueModelDisplayMap(activeModels, p.model_display_names);
                const totalCount = cleanModelIds([...(p.custom_models ?? []), ...p.models]).length;
                const previewModels = activeModels
                  .slice(0, 4)
                  .map((m) => labelMap[m] ?? formatModelDisplayName(m, p.model_display_names))
                  .join(", ");
                const prefix = p.default_model
                  ? `Default: ${formatModelDisplayName(p.default_model, p.model_display_names)} · `
                  : "";
                const countLabel = `${activeModels.length}/${totalCount} enabled`;
                const subtitleCore = previewModels
                  ? `${prefix}${countLabel}: ${previewModels}`
                  : totalCount > 0
                    ? `${prefix}${countLabel} (click Edit to choose models)`
                    : `${prefix}0 models`;
                const subtitle = p.base_url ? `${p.base_url} · ${subtitleCore}` : subtitleCore;
                const extraCount =
                  activeModels.length > 4 ? `+${activeModels.length - 4} more` : undefined;
                const fullTooltip =
                  activeModels.length > 0
                    ? `${p.base_url ? `${p.base_url} · ` : ""}${activeModels
                        .map((m) => labelMap[m] ?? m)
                        .join(", ")}`
                    : p.base_url ?? undefined;

                return (
                  <ResourceCard
                    key={p.id}
                    title={p.label}
                    badges={
                      <>
                        <Badge tone="brand">{p.provider_type}</Badge>
                        {p.is_default && <Badge tone="success">Default</Badge>}
                        {p.key_preview && (
                          <code className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-muted)]">
                            {p.key_preview}
                          </code>
                        )}
                      </>
                    }
                    subtitle={subtitle}
                    subtitleSuffix={extraCount}
                    subtitleTitle={fullTooltip}
                    actions={
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                          loading={discoverMutation.isPending}
                          onClick={() => discoverMutation.mutate(p.id)}
                        >
                          Sync Models
                        </Button>
                        <IconButton
                          label="Edit provider"
                          variant="secondary"
                          size="sm"
                          icon={<Pencil className="h-3.5 w-3.5" />}
                          onClick={() => openEditModal(p)}
                        />
                        <Switch
                          checked={p.is_enabled}
                          onChange={(checked) =>
                            toggleMutation.mutate({ id: p.id, is_enabled: checked })
                          }
                        />
                        <IconButton
                          label="Delete provider"
                          variant="danger"
                          size="sm"
                          icon={<Trash2 className="h-4 w-4" />}
                          onClick={() => setDeleteTarget(p)}
                        />
                      </>
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          resetModal();
        }}
        title={editingProvider ? `Edit ${editingProvider.label}` : "Add Model Provider"}
        description={
          editingProvider
            ? "Update label, key override, special custom models, enabled models, and default model."
            : "Your API key is encrypted with AES-256-GCM before storage."
        }
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setModalOpen(false);
                resetModal();
              }}
            >
              Cancel
            </Button>
            <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {editingProvider ? "Save Changes" : "Save Provider"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Select
              label="Provider"
              disabled={Boolean(editingProvider)}
              options={PROVIDER_OPTIONS}
              value={providerType}
              onChange={(e) => setProviderType(e.target.value as ProviderType)}
            />
            <Input
              label="Label"
              placeholder="e.g. Work OpenAI or Personal Gemini"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <Input
            label={
              editingProvider
                ? "New API Key (leave blank to keep existing)"
                : providerType === "openai_compatible"
                  ? "API Key (optional for local Ollama)"
                  : "API Key"
            }
            type="password"
            autoComplete="new-password"
            placeholder={
              editingProvider
                ? editingProvider.key_preview
                  ? `Leave blank to keep ${editingProvider.key_preview}`
                  : "Enter new API key (optional)"
                : "sk-..."
            }
            hint={
              editingProvider && editingProvider.has_api_key
                ? `Saved key (${editingProvider.key_preview ?? "encrypted"}) will stay active unless you enter a new key.`
                : undefined
            }
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />

          {(providerType === "openai_compatible" ||
            providerType === "openai" ||
            Boolean(baseUrl)) && (
            <Input
              label="Base URL"
              placeholder={
                providerType === "openai_compatible"
                  ? "http://localhost:11434/v1 or https://openrouter.ai/api/v1"
                  : "Optional custom OpenAI proxy URL"
              }
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          )}

          <div className="grid gap-3 md:grid-cols-2 items-end">
            <Select
              label="Default Model"
              searchable
              options={[
                { value: "", label: "Auto (first enabled model)" },
                ...enabledFormModels.map((m) => ({
                  value: m,
                  label: formDisplayMap[m] ?? formatModelDisplayName(m, modalDisplayNames),
                })),
              ]}
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
            />
            <div className="pb-1.5">
              <Switch
                checked={isDefault}
                onChange={setIsDefault}
                showStateLabel
                label="Set as default provider"
              />
            </div>
          </div>

          {!editingProvider && (
            <Input
              label="Initial Models (comma-separated, optional)"
              placeholder="Leave blank for curated defaults or sync after saving"
              value={modelsText}
              onChange={(e) => setModelsText(e.target.value)}
            />
          )}

          {/* Special / Custom Models */}
          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Special / Custom Models (preserved across API syncs)
            </label>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  placeholder="Add custom or preview model ID (e.g. gemini-2.5-pro-exp)..."
                  value={customModelDraft}
                  onChange={(e) => setCustomModelDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomModel();
                    }
                  }}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={handleAddCustomModel}
              >
                Add
              </Button>
            </div>
            {customModels.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {customModels.map((m) => (
                  <Chip
                    key={m}
                    tone="brand"
                    label={formDisplayMap[m] ?? formatModelDisplayName(m, modalDisplayNames)}
                    trailing={
                      <IconButton
                        label={`Remove ${m}`}
                        variant="ghost"
                        size="sm"
                        className="!h-4 !w-4"
                        icon={<X className="h-3 w-3" />}
                        onClick={() => handleRemoveCustomModel(m)}
                      />
                    }
                  />
                ))}
              </div>
            )}
          </div>

          {/* Enabled Models Matrix (Displayed when catalog or custom models exist) */}
          {editingProvider && (
            <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    Enabled Models ({enabledFormModels.length} of {allFormModels.length})
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Only checked models appear in the Chat model selector.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    leftIcon={<RefreshCw className="h-3 w-3" />}
                    loading={modalSyncing}
                    onClick={() => void handleSyncInsideModal()}
                  >
                    Sync
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEnabledSelection([...allFormModels])}
                  >
                    Enable All
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEnabledSelection([]);
                      setDefaultModel("");
                    }}
                  >
                    Select None
                  </Button>
                </div>
              </div>

              {allFormModels.length > 0 && (
                <>
                  <Input
                    pill
                    placeholder="Filter models..."
                    leftAdornment={<Search className="h-3.5 w-3.5" />}
                    value={modelFilter}
                    onChange={(e) => setModelFilter(e.target.value)}
                  />
                  <div className="max-h-52 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/25 divide-y divide-[var(--border-subtle)]">
                    {filteredFormModels.length === 0 ? (
                      <p className="p-3 text-center text-xs text-[var(--text-muted)]">
                        No models match "{modelFilter}".
                      </p>
                    ) : (
                      filteredFormModels.map((modelId) => {
                        const isChecked = enabledSelection.includes(modelId);
                        const isCustom = customModels.includes(modelId);
                        const isDefModel = defaultModel === modelId;
                        return (
                          <div key={modelId} className="px-3 py-2" title={modelId}>
                            <Checkbox
                              checked={isChecked}
                              onChange={(checked) => handleToggleModel(modelId, checked)}
                              label={
                                formDisplayMap[modelId] ??
                                formatModelDisplayName(modelId, modalDisplayNames)
                              }
                              trailing={
                                <div className="flex items-center gap-1.5">
                                  {isCustom && <Badge tone="brand">Custom</Badge>}
                                  {isDefModel && <Badge tone="success">Default</Badge>}
                                </div>
                              }
                            />
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        loading={deleteMutation.isPending}
        title="Remove Provider"
        description={`Remove "${deleteTarget?.label ?? ""}"? Its encrypted API key will be permanently deleted.`}
        confirmLabel="Remove Provider"
      />
    </div>
  );
}

function ToolsSettingsSection() {
  const qc = useQueryClient();
  const { data: settings, isLoading } = useQuery({
    queryKey: ["tool-settings"],
    queryFn: () => apiFetch<ToolSettings>("/providers/tool-settings"),
  });
  const { data: providers } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });

  const [searchProvider, setSearchProvider] = useState<string | null>(null);
  const [searchApiKey, setSearchApiKey] = useState("");
  const [searxngUrl, setSearxngUrl] = useState<string | null>(null);
  const [extractorProvider, setExtractorProvider] = useState<string | null>(null);
  const [extractorApiKey, setExtractorApiKey] = useState("");
  const [embeddingProviderId, setEmbeddingProviderId] = useState<string | null>(null);
  const [embeddingModel, setEmbeddingModel] = useState<string | null>(null);
  const [imageProviderId, setImageProviderId] = useState<string | null>(null);
  const [imageModel, setImageModel] = useState<string | null>(null);
  const [titleProviderId, setTitleProviderId] = useState<string | null>(null);
  const [titleModel, setTitleModel] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<ToolSettings>("/providers/tool-settings", {
        method: "PUT",
        body: JSON.stringify({
          search_provider: searchProvider ?? settings?.search_provider ?? "duckduckgo",
          search_api_key: searchApiKey || undefined,
          searxng_url: searxngUrl ?? settings?.searxng_url ?? undefined,
          pro_extractor_provider:
            (extractorProvider ?? settings?.pro_extractor_provider ?? "") || null,
          clear_pro_extractor: (extractorProvider ?? settings?.pro_extractor_provider ?? "") === "",
          extractor_api_key: extractorApiKey || undefined,
          embedding_provider_id:
            (embeddingProviderId ?? settings?.embedding_provider_id ?? "") || null,
          embedding_model: (embeddingModel ?? settings?.embedding_model ?? "") || null,
          image_provider_id: (imageProviderId ?? settings?.image_provider_id ?? "") || null,
          image_model: (imageModel ?? settings?.image_model ?? "") || null,
          title_provider_id: (titleProviderId ?? settings?.title_provider_id ?? "") || null,
          title_model: (titleModel ?? settings?.title_model ?? "") || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tool-settings"] });
      setSearchApiKey("");
      setExtractorApiKey("");
      toast.success("Tool & utility model settings saved");
    },
    onError: (err) => toast.error("Failed to save settings", err instanceof Error ? err.message : undefined),
  });

  const providerChoices = [
    { value: "", label: "Not configured" },
    ...(providers ?? []).map((p) => ({ value: p.id, label: `${p.label} (${p.provider_type})` })),
  ];

  const activeSearch = searchProvider ?? settings?.search_provider ?? "duckduckgo";
  const activeExt = extractorProvider ?? settings?.pro_extractor_provider ?? "";

  return (
    <div>
      <PageHeader
        title="Web Search, Extraction & Models"
        subtitle="DuckDuckGo + multi-stage Playwright extraction work out of the box with zero extra keys."
        actions={
          <Button
            disabled={isLoading || !settings}
            loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            Save Changes
          </Button>
        }
      />

      <div className="p-6">
        {isLoading || !settings ? (
          <Skeleton className="h-80" />
        ) : (
          <Card>
            <CardBody className="space-y-6 p-6">
              <div>
                <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-placeholder)]">
                  Web Search &amp; Page Extraction
                </h4>
                <div className="grid gap-4 md:grid-cols-2 items-start">
                  <Select
                    label="Web Search Provider"
                    options={SEARCH_OPTIONS}
                    value={activeSearch}
                    onChange={(e) => setSearchProvider(e.target.value)}
                  />
                  {activeSearch === "searxng" ? (
                    <Input
                      label="SearXNG Instance URL"
                      autoComplete="off"
                      placeholder="https://search.yourdomain.com"
                      value={searxngUrl ?? settings.searxng_url ?? ""}
                      onChange={(e) => setSearxngUrl(e.target.value)}
                    />
                  ) : activeSearch !== "duckduckgo" ? (
                    <Input
                      label="Search API Key"
                      type="password"
                      autoComplete="new-password"
                      placeholder={settings.search_key_preview ?? "Enter API key"}
                      value={searchApiKey}
                      onChange={(e) => setSearchApiKey(e.target.value)}
                    />
                  ) : (
                    <Input
                      label="Search API Key"
                      disabled
                      placeholder="No API key required (built-in default)"
                      value=""
                      readOnly
                    />
                  )}

                  <Select
                    label="Page Content Extraction Waterfall"
                    options={EXTRACTOR_OPTIONS}
                    value={activeExt}
                    onChange={(e) => setExtractorProvider(e.target.value)}
                  />
                  {activeExt ? (
                    <Input
                      label="Extractor API Key"
                      type="password"
                      autoComplete="new-password"
                      placeholder={settings.extractor_key_preview ?? "Enter API key"}
                      value={extractorApiKey}
                      onChange={(e) => setExtractorApiKey(e.target.value)}
                    />
                  ) : (
                    <Input
                      label="Extractor API Key"
                      disabled
                      placeholder="No API key required (built-in extraction)"
                      value=""
                      readOnly
                    />
                  )}
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-5">
                <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-placeholder)]">
                  Utility Models (Embeddings, Images &amp; Auto-Titling)
                </h4>
                <div className="grid gap-4 md:grid-cols-2">
                  <Select
                    label="Embedding Provider (for pgvector RAG)"
                    options={providerChoices}
                    value={embeddingProviderId ?? settings.embedding_provider_id ?? ""}
                    onChange={(e) => setEmbeddingProviderId(e.target.value)}
                  />
                  <Input
                    label="Embedding Model ID"
                    placeholder="e.g. text-embedding-3-small or text-embedding-004"
                    value={embeddingModel ?? settings.embedding_model ?? ""}
                    onChange={(e) => setEmbeddingModel(e.target.value)}
                  />
                  <Select
                    label="Image Generation Provider"
                    options={providerChoices}
                    value={imageProviderId ?? settings.image_provider_id ?? ""}
                    onChange={(e) => setImageProviderId(e.target.value)}
                  />
                  <Input
                    label="Image Generation Model ID"
                    placeholder="e.g. gpt-image-1 or imagen-3.0-generate-002"
                    value={imageModel ?? settings.image_model ?? ""}
                    onChange={(e) => setImageModel(e.target.value)}
                  />
                  <Select
                    label="Auto-Title & Memory Provider (optional fast model)"
                    options={providerChoices}
                    value={titleProviderId ?? settings.title_provider_id ?? ""}
                    onChange={(e) => setTitleProviderId(e.target.value)}
                  />
                  <Input
                    label="Auto-Title / Memory Model ID"
                    placeholder="e.g. gpt-4o-mini or gemini-2.5-flash"
                    value={titleModel ?? settings.title_model ?? ""}
                    onChange={(e) => setTitleModel(e.target.value)}
                  />
                </div>
              </div>
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}

function ProfileSection() {
  const { account, setAccount } = useAuthStore();
  const chatWidth = useUiStore((s) => s.chatWidth);
  const setChatWidth = useUiStore((s) => s.setChatWidth);
  const [displayName, setDisplayName] = useState(account?.display_name ?? "");
  const [bio, setBio] = useState(account?.profile_bio ?? "");
  const [instructions, setInstructions] = useState(account?.global_instructions ?? "");
  const [saving, setSaving] = useState(false);

  const onSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await apiFetch<Account>("/accounts/me", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: displayName,
          profile_bio: bio,
          global_instructions: instructions,
        }),
      });
      setAccount(updated);
      toast.success("Profile & global instructions updated");
    } catch (err) {
      toast.error("Update failed", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Profile & Global Custom Instructions"
        subtitle="Applied as your baseline system context across chats unless overridden by an Agent."
      />
      <div className="p-6 max-w-4xl space-y-5">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Chat Output &amp; Margin Width</CardTitle>
              <CardDescription>
                Choose how wide conversation messages and the composer stretch on larger screens.
              </CardDescription>
            </div>
          </CardHeader>
          <CardBody className="grid gap-3 md:grid-cols-3">
            {(
              [
                {
                  id: "default",
                  label: "Default",
                  meta: "768px",
                  desc: "Focused centered reading column with generous side margins.",
                },
                {
                  id: "wide",
                  label: "Wide",
                  meta: "1024px",
                  desc: "Balanced medium margins for code blocks, diffs, and tables.",
                },
                {
                  id: "fill",
                  label: "Fill",
                  meta: "Full width",
                  desc: "Uses the entire canvas width with minimal edge padding.",
                },
              ] as { id: ChatWidthMode; label: string; meta: string; desc: string }[]
            ).map((opt) => {
              const selected = chatWidth === opt.id;
              return (
                <Card
                  key={opt.id}
                  hoverable
                  className={
                    selected
                      ? "!border-[var(--brand-primary)] bg-[var(--brand-soft)]/35 ring-1 ring-[var(--brand-primary)]/20"
                      : ""
                  }
                >
                  <CardBody className="flex h-full flex-col justify-between gap-3 p-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--text-heading)]">
                          {opt.label}
                        </span>
                        <Badge tone={selected ? "brand" : "neutral"}>{opt.meta}</Badge>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                        {opt.desc}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={selected ? "brand" : "secondary"}
                      onClick={() => {
                        setChatWidth(opt.id);
                        toast.success(`Chat width set to ${opt.label}`);
                      }}
                    >
                      {selected ? "Active" : `Use ${opt.label}`}
                    </Button>
                  </CardBody>
                </Card>
              );
            })}
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-6">
            <form onSubmit={onSave} className="space-y-4">
              <Input
                label="Display Name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
              <Textarea
                label="About You (Context)"
                rows={3}
                placeholder="Role, preferred tech stack, timezone, projects..."
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
              <Textarea
                label="Global Response Instructions"
                rows={6}
                placeholder="How should models format answers, cite sources, handle code, or adjust tone?"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
              <div className="flex justify-end pt-2">
                <Button type="submit" leftIcon={<Sparkles className="h-4 w-4" />} loading={saving}>
                  Save Instructions
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function SecuritySection() {
  const qc = useQueryClient();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changing, setChanging] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<RefreshSession | null>(null);

  const { data: sessions, isLoading } = useQuery({
    queryKey: ["sessions"],
    queryFn: () => apiFetch<RefreshSession[]>("/accounts/me/sessions"),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/accounts/me/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sessions"] });
      setRevokeTarget(null);
      toast.info("Session revoked");
    },
  });

  const onChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setChanging(true);
    try {
      await apiFetch("/accounts/me/password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword("");
      setNewPassword("");
      toast.success("Password updated");
    } catch (err) {
      toast.error("Password change failed", err instanceof Error ? err.message : undefined);
    } finally {
      setChanging(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Password & Active Sessions"
        subtitle="Argon2id password protection and rotating refresh session management."
      />
      <div className="p-6 max-w-4xl space-y-5">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Change Password</CardTitle>
              <CardDescription>Passwords are stored with Argon2id hashing.</CardDescription>
            </div>
          </CardHeader>
          <CardBody>
            <form onSubmit={onChangePassword} className="grid gap-4 md:grid-cols-2">
              <Input
                label="Current Password"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <Input
                label="New Password"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <div className="md:col-span-2 flex justify-end">
                <Button type="submit" loading={changing}>
                  Update Password
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Active Refresh Sessions</CardTitle>
              <CardDescription>Revoke any device session you no longer recognize.</CardDescription>
            </div>
          </CardHeader>
          <CardBody className="space-y-2.5">
            {isLoading ? (
              <Skeleton className="h-16" />
            ) : !sessions?.length ? (
              <p className="text-xs text-[var(--text-muted)]">No active sessions found.</p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-[var(--text-heading)]">
                      {s.user_agent || "Unknown client"}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      IP: {s.ip_address || "n/a"} · Created {new Date(s.created_at).toLocaleString()}
                    </p>
                  </div>
                  <Button
                    variant="danger-outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => setRevokeTarget(s)}
                  >
                    Revoke
                  </Button>
                </div>
              ))
            )}
          </CardBody>
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) revokeMutation.mutate(revokeTarget.id);
        }}
        loading={revokeMutation.isPending}
        title="Revoke Session"
        description="This device will be signed out and will need to log in again."
        confirmLabel="Revoke Session"
      />
    </div>
  );
}

function McpServersSection() {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMcp, setEditingMcp] = useState<McpServerConfig | null>(null);
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<"streamable_http" | "sse">("streamable_http");
  const [url, setUrl] = useState("");
  const [authHeader, setAuthHeader] = useState("");
  const [requireApproval, setRequireApproval] = useState(true);
  const [deleteMcpTarget, setDeleteMcpTarget] = useState<McpServerConfig | null>(null);

  const { data: servers = [], isLoading } = useQuery({
    queryKey: ["mcp-servers"],
    queryFn: () => apiFetch<McpServerConfig[]>("/mcp"),
  });

  const resetMcpModal = () => {
    setEditingMcp(null);
    setName("");
    setTransport("streamable_http");
    setUrl("");
    setAuthHeader("");
    setRequireApproval(true);
  };

  const openAddMcp = () => {
    resetMcpModal();
    setModalOpen(true);
  };

  const openEditMcp = (srv: McpServerConfig) => {
    setEditingMcp(srv);
    setName(srv.name);
    setTransport(srv.transport);
    setUrl(srv.url);
    setAuthHeader("");
    setRequireApproval(srv.require_approval);
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editingMcp) {
        const patch: Record<string, unknown> = {
          name,
          transport,
          url,
          require_approval: requireApproval,
        };
        if (authHeader.trim()) {
          patch.headers = { Authorization: authHeader.trim() };
        }
        return apiFetch<McpServerConfig>(`/mcp/${editingMcp.id}`, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
      }
      return apiFetch<McpServerConfig>("/mcp", {
        method: "POST",
        body: JSON.stringify({
          name,
          transport,
          url,
          headers: authHeader.trim() ? { Authorization: authHeader.trim() } : null,
          require_approval: requireApproval,
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp-servers"] });
      setModalOpen(false);
      toast.success(editingMcp ? "MCP server updated" : "MCP server added");
      resetMcpModal();
    },
    onError: (err) => toast.error("Failed to save MCP server", err instanceof Error ? err.message : undefined),
  });

  const discoverMutation = useMutation({
    mutationFn: (id: string) => apiFetch<McpServerConfig>(`/mcp/${id}/discover`, { method: "POST" }),
    onSuccess: (srv) => {
      qc.invalidateQueries({ queryKey: ["mcp-servers"] });
      toast.success(`Discovered ${srv.tools.length} tools`, srv.name);
    },
    onError: (err) => toast.error("MCP discovery failed", err instanceof Error ? err.message : undefined),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      apiFetch(`/mcp/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mcp-servers"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/mcp/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp-servers"] });
      setDeleteMcpTarget(null);
      toast.info("MCP server removed");
    },
  });

  return (
    <div>
      <PageHeader
        title="MCP Servers"
        subtitle="Connect external Streamable HTTP or SSE MCP servers. Auth headers are AES-256-GCM encrypted."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openAddMcp}>
            Add MCP Server
          </Button>
        }
      />

      <div className="p-6 max-w-4xl">
        {isLoading ? (
          <Skeleton className="h-28" />
        ) : servers.length === 0 ? (
          <EmptyState
            icon={<Plug className="h-7 w-7" />}
            title="No MCP servers configured"
            description="Attach external Model Context Protocol servers to extend PMC with custom tools."
            action={
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openAddMcp}>
                Add MCP Server
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {servers.map((srv) => (
              <ResourceCard
                key={srv.id}
                title={srv.name}
                badges={
                  <>
                    <Badge tone="brand">{srv.transport}</Badge>
                    {srv.require_approval && <Badge tone="warning">Click-to-approve</Badge>}
                    <Badge tone="neutral">{srv.tools.length} tools</Badge>
                  </>
                }
                subtitle={srv.url}
                actions={
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                      loading={discoverMutation.isPending}
                      onClick={() => discoverMutation.mutate(srv.id)}
                    >
                      Discover Tools
                    </Button>
                    <IconButton
                      label="Edit MCP server"
                      variant="secondary"
                      size="sm"
                      icon={<Pencil className="h-3.5 w-3.5" />}
                      onClick={() => openEditMcp(srv)}
                    />
                    <Switch
                      checked={srv.is_enabled}
                      onChange={(is_enabled) =>
                        toggleMutation.mutate({ id: srv.id, patch: { is_enabled } })
                      }
                    />
                    <IconButton
                      label="Delete MCP server"
                      variant="danger"
                      size="sm"
                      icon={<Trash2 className="h-4 w-4" />}
                      onClick={() => setDeleteMcpTarget(srv)}
                    />
                  </>
                }
              />
            ))}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          resetMcpModal();
        }}
        title={editingMcp ? `Edit ${editingMcp.name}` : "Add MCP Server"}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setModalOpen(false);
                resetMcpModal();
              }}
            >
              Cancel
            </Button>
            <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {editingMcp ? "Save Changes" : "Save Server"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Server Name"
            placeholder="e.g. GitHub MCP"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Select
            label="Transport"
            options={[
              { value: "streamable_http", label: "Streamable HTTP" },
              { value: "sse", label: "Server-Sent Events (SSE)" },
            ]}
            value={transport}
            onChange={(e) => setTransport(e.target.value as "streamable_http" | "sse")}
          />
          <Input
            label="Endpoint URL"
            placeholder="https://mcp.example.com/mcp"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Input
            label={
              editingMcp
                ? "New Authorization Header (leave blank to keep existing)"
                : "Authorization Header (optional, encrypted)"
            }
            type="password"
            autoComplete="new-password"
            placeholder={editingMcp ? "Leave blank to keep existing header" : "Bearer ..."}
            value={authHeader}
            onChange={(e) => setAuthHeader(e.target.value)}
          />
          <Switch
            checked={requireApproval}
            onChange={setRequireApproval}
            showStateLabel
            label="Require click-to-approve before running tools"
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteMcpTarget)}
        onClose={() => setDeleteMcpTarget(null)}
        onConfirm={() => {
          if (deleteMcpTarget) deleteMutation.mutate(deleteMcpTarget.id);
        }}
        loading={deleteMutation.isPending}
        title="Remove MCP Server"
        description={`Remove "${deleteMcpTarget?.name ?? ""}" and unlink its tools from your agents?`}
        confirmLabel="Remove Server"
      />
    </div>
  );
}

function DeepResearchSettingsSection() {
  const qc = useQueryClient();
  const { data: settings, isLoading } = useQuery({
    queryKey: ["deep-research-settings"],
    queryFn: () => apiFetch<DeepResearchSettings>("/deep-research/settings"),
  });
  const { data: providers = [] } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });

  const [readerProviderId, setReaderProviderId] = useState<string | null>(null);
  const [readerModelId, setReaderModelId] = useState<string | null>(null);
  const [writerProviderId, setWriterProviderId] = useState<string | null>(null);
  const [writerModelId, setWriterModelId] = useState<string | null>(null);
  const [maxGapRounds, setMaxGapRounds] = useState<number | null>(null);
  const [maxSourcesPerRound, setMaxSourcesPerRound] = useState<number | null>(null);
  const [maxTotalSources, setMaxTotalSources] = useState<number | null>(null);
  const [maxItemRetries, setMaxItemRetries] = useState<number | null>(null);
  const [fetchConcurrency, setFetchConcurrency] = useState<number | null>(null);
  const [maxPageChars, setMaxPageChars] = useState<number | null>(null);

  const enabledProviders = providers.filter((p) => p.is_enabled);
  const providerChoices = [
    { value: "", label: "Select provider..." },
    ...enabledProviders.map((p) => ({ value: p.id, label: `${p.label} (${p.provider_type})` })),
  ];

  const activeReaderPid = readerProviderId ?? settings?.reader_provider_id ?? "";
  const activeWriterPid = writerProviderId ?? settings?.writer_provider_id ?? "";
  const activeReaderModel = readerModelId ?? settings?.reader_model_id ?? "";
  const activeWriterModel = writerModelId ?? settings?.writer_model_id ?? "";

  const readerModels = (() => {
    const p = providers.find((item) => item.id === activeReaderPid);
    return p ? getProviderEnabledModels(p) : [];
  })();
  const writerModels = (() => {
    const p = providers.find((item) => item.id === activeWriterPid);
    return p ? getProviderEnabledModels(p) : [];
  })();

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<DeepResearchSettings>("/deep-research/settings", {
        method: "PUT",
        body: JSON.stringify({
          reader_provider_id: activeReaderPid || null,
          reader_model_id: activeReaderModel.trim() || null,
          writer_provider_id: activeWriterPid || null,
          writer_model_id: activeWriterModel.trim() || null,
          max_gap_rounds: maxGapRounds ?? settings?.max_gap_rounds ?? 2,
          max_sources_per_round: maxSourcesPerRound ?? settings?.max_sources_per_round ?? 8,
          max_total_sources: maxTotalSources ?? settings?.max_total_sources ?? 24,
          max_item_retries: maxItemRetries ?? settings?.max_item_retries ?? 3,
          fetch_concurrency: fetchConcurrency ?? settings?.fetch_concurrency ?? 3,
          max_page_chars: maxPageChars ?? settings?.max_page_chars ?? 18000,
        }),
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["deep-research-settings"], updated);
      toast.success("Deep Research settings saved.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div>
      <PageHeader
        title="Deep Research Models & Caps"
        subtitle="Configure your Reader model (collect & filter) and Planner/Writer model (blueprint, gap check & final report)."
        actions={
          <Button
            disabled={isLoading || !settings}
            loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            Save Changes
          </Button>
        }
      />

      <div className="p-6">
        {isLoading || !settings ? (
          <Skeleton className="h-80" />
        ) : (
          <div className="space-y-5">
            <Card>
              <CardHeader>
                <div className="min-w-0">
                  <CardTitle>Role-Split Model Selection</CardTitle>
                  <CardDescription>
                    Models can come from different providers. Each new job snapshots these selections so changing settings never affects running jobs.
                  </CardDescription>
                </div>
                <Badge tone={settings.is_configured ? "success" : "warning"} className="shrink-0">
                  {settings.is_configured ? "Configured" : "Setup Required"}
                </Badge>
              </CardHeader>
              <CardBody className="space-y-6">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-[var(--accent)]" />
                    <span className="text-sm font-semibold text-[var(--text-heading)]">
                      Reader Model (Stage 1 &amp; 2 — Collect &amp; Filter)
                    </span>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Select
                      label="Reader Provider"
                      options={providerChoices}
                      value={activeReaderPid}
                      onChange={(e) => {
                        setReaderProviderId(e.target.value);
                        setReaderModelId("");
                      }}
                    />
                    {readerModels.length > 0 ? (
                      <Select
                        label="Reader Model"
                        options={(() => {
                          const p = enabledProviders.find((item) => item.id === activeReaderPid);
                          const labels = getUniqueModelDisplayMap(
                            readerModels,
                            p?.model_display_names
                          );
                          return [
                            { value: "", label: "Select model..." },
                            ...readerModels.map((m) => ({ value: m, label: labels[m] ?? m })),
                          ];
                        })()}
                        value={activeReaderModel}
                        onChange={(e) => setReaderModelId(e.target.value)}
                      />
                    ) : (
                      <Input
                        label="Reader Model ID"
                        placeholder="e.g. gemini-2.5-flash or gpt-4o-mini"
                        value={activeReaderModel}
                        onChange={(e) => setReaderModelId(e.target.value)}
                      />
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                    <span className="text-sm font-semibold text-[var(--text-heading)]">
                      Planner + Writer Model (Blueprint, Gap Check &amp; Final Report)
                    </span>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Select
                      label="Planner + Writer Provider"
                      options={providerChoices}
                      value={activeWriterPid}
                      onChange={(e) => {
                        setWriterProviderId(e.target.value);
                        setWriterModelId("");
                      }}
                    />
                    {writerModels.length > 0 ? (
                      <Select
                        label="Planner + Writer Model"
                        options={(() => {
                          const p = enabledProviders.find((item) => item.id === activeWriterPid);
                          const labels = getUniqueModelDisplayMap(
                            writerModels,
                            p?.model_display_names
                          );
                          return [
                            { value: "", label: "Select model..." },
                            ...writerModels.map((m) => ({ value: m, label: labels[m] ?? m })),
                          ];
                        })()}
                        value={activeWriterModel}
                        onChange={(e) => setWriterModelId(e.target.value)}
                      />
                    ) : (
                      <Input
                        label="Planner + Writer Model ID"
                        placeholder="e.g. claude-sonnet-4-20250514 or gemini-2.5-pro"
                        value={activeWriterModel}
                        onChange={(e) => setWriterModelId(e.target.value)}
                      />
                    )}
                  </div>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="min-w-0">
                  <CardTitle>Pipeline Guardrails &amp; Limits</CardTitle>
                  <CardDescription>
                    Hard caps prevent runaway Writer → Reader loops and control BYOK token cost.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardBody className="grid gap-4 md:grid-cols-3">
                <Input
                  label="Max Gap-Fill Rounds (0–5)"
                  type="number"
                  min={0}
                  max={5}
                  value={String(maxGapRounds ?? settings.max_gap_rounds)}
                  onChange={(e) => setMaxGapRounds(Number(e.target.value))}
                />
                <Input
                  label="Max Sources / Round (2–20)"
                  type="number"
                  min={2}
                  max={20}
                  value={String(maxSourcesPerRound ?? settings.max_sources_per_round)}
                  onChange={(e) => setMaxSourcesPerRound(Number(e.target.value))}
                />
                <Input
                  label="Max Total Sources / Job (4–80)"
                  type="number"
                  min={4}
                  max={80}
                  value={String(maxTotalSources ?? settings.max_total_sources)}
                  onChange={(e) => setMaxTotalSources(Number(e.target.value))}
                />
                <Input
                  label="Max Item Retries (1–5)"
                  type="number"
                  min={1}
                  max={5}
                  value={String(maxItemRetries ?? settings.max_item_retries)}
                  onChange={(e) => setMaxItemRetries(Number(e.target.value))}
                />
                <Input
                  label="Fetch Concurrency (1–8)"
                  type="number"
                  min={1}
                  max={8}
                  value={String(fetchConcurrency ?? settings.fetch_concurrency)}
                  onChange={(e) => setFetchConcurrency(Number(e.target.value))}
                />
                <Input
                  label="Max Page Chars (4k–60k)"
                  type="number"
                  min={4000}
                  max={60000}
                  step={1000}
                  value={String(maxPageChars ?? settings.max_page_chars)}
                  onChange={(e) => setMaxPageChars(Number(e.target.value))}
                />
              </CardBody>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

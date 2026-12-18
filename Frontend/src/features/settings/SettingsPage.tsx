import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Globe,
  KeyRound,
  Plug,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  UserCog,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  IconButton,
  InnerSidebarLayout,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  SummaryCard,
  Switch,
  Textarea,
  toast,
} from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import type {
  Account,
  McpServerConfig,
  ProviderConfig,
  ProviderType,
  RefreshSession,
  ToolSettings,
} from "@/types/api";

type SettingsTab = "providers" | "tools" | "mcp" | "profile" | "security";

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
  const [tab, setTab] = useState<SettingsTab>("providers");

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
      {tab === "mcp" && <McpServersSection />}
      {tab === "profile" && <ProfileSection />}
      {tab === "security" && <SecuritySection />}
    </InnerSidebarLayout>
  );
}

function ProvidersSection() {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProviderConfig | null>(null);
  const [providerType, setProviderType] = useState<ProviderType>("openai");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [modelsText, setModelsText] = useState("");
  const [isDefault, setIsDefault] = useState(false);

  const { data: providers, isLoading } = useQuery({
    queryKey: ["providers"],
    queryFn: () => apiFetch<ProviderConfig[]>("/providers"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<ProviderConfig>("/providers", {
        method: "POST",
        body: JSON.stringify({
          provider_type: providerType,
          label: label || providerType.toUpperCase(),
          api_key: apiKey || null,
          base_url: baseUrl || null,
          models: modelsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          is_default: isDefault,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["providers"] });
      toast.success("Provider added", "API key encrypted with AES-256-GCM.");
      setModalOpen(false);
      setLabel("");
      setApiKey("");
      setBaseUrl("");
      setModelsText("");
      setIsDefault(false);
    },
    onError: (err) => toast.error("Failed to save provider", err instanceof Error ? err.message : undefined),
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

  const totalModels = (providers ?? []).reduce((sum, p) => sum + p.models.length, 0);
  const enabledCount = (providers ?? []).filter((p) => p.is_enabled).length;

  return (
    <div>
      <PageHeader
        title="Model Providers"
        subtitle="Keys are encrypted per-account with AES-256-GCM and never exposed in full after saving."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setModalOpen(true)}>
            Add Provider
          </Button>
        }
      />

      <div className="p-6 grid gap-5 lg:grid-cols-[1fr_280px] items-start">
        <div>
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
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setModalOpen(true)}>
                  Add Your First Provider
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {providers.map((p) => (
                <Card key={p.id} hoverable>
                  <CardBody className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-medium text-[var(--text-heading)]">
                          {p.label}
                        </span>
                        <Badge tone="brand">{p.provider_type}</Badge>
                        {p.is_default && <Badge tone="success">Default</Badge>}
                        {p.key_preview && (
                          <code className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-muted)]">
                            {p.key_preview}
                          </code>
                        )}
                      </div>
                      {p.base_url && (
                        <p className="truncate text-xs text-[var(--text-muted)]">{p.base_url}</p>
                      )}
                      <p className="text-xs text-[var(--text-muted)]">
                        {p.models.length} model{p.models.length === 1 ? "" : "s"}:{" "}
                        {p.models.slice(0, 4).join(", ")}
                        {p.models.length > 4 ? ` +${p.models.length - 4} more` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                        loading={discoverMutation.isPending}
                        onClick={() => discoverMutation.mutate(p.id)}
                      >
                        Sync Models
                      </Button>
                      <Switch
                        checked={p.is_enabled}
                        onChange={(checked) => toggleMutation.mutate({ id: p.id, is_enabled: checked })}
                      />
                      <IconButton
                        label="Delete provider"
                        variant="danger"
                        size="sm"
                        icon={<Trash2 className="h-4 w-4" />}
                        onClick={() => setDeleteTarget(p)}
                      />
                    </div>
                  </CardBody>
                </Card>
              ))}
            </div>
          )}
        </div>

        <SummaryCard
          highlightLabel="Configured Models"
          highlightValue={totalModels}
          details={[
            { label: "Providers", value: providers?.length ?? 0 },
            { label: "Active", value: enabledCount },
            { label: "Encryption", value: "AES-256-GCM" },
          ]}
        />
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add Model Provider"
        description="Your API key is encrypted with AES-256-GCM before storage."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button loading={createMutation.isPending} onClick={() => createMutation.mutate()}>
              Save Provider
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select
            label="Provider"
            options={PROVIDER_OPTIONS}
            value={providerType}
            onChange={(e) => setProviderType(e.target.value as ProviderType)}
          />
          <Input
            label="Label"
            placeholder="e.g. Work OpenAI or Local Ollama"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <Input
            label={providerType === "openai_compatible" ? "API Key (optional for local Ollama)" : "API Key"}
            type="password"
            placeholder="sk-..."
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          {(providerType === "openai_compatible" || providerType === "openai") && (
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
          <Input
            label="Models (comma-separated, optional)"
            placeholder="Leave blank for curated defaults or click Sync Models after saving"
            value={modelsText}
            onChange={(e) => setModelsText(e.target.value)}
          />
          <Switch
            checked={isDefault}
            onChange={setIsDefault}
            showStateLabel
            label="Set as default provider"
          />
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
                <div className="grid gap-4 md:grid-cols-2">
                  <Select
                    label="Web Search Provider"
                    options={SEARCH_OPTIONS}
                    value={activeSearch}
                    onChange={(e) => setSearchProvider(e.target.value)}
                  />
                  {activeSearch === "searxng" ? (
                    <Input
                      label="SearXNG Instance URL"
                      placeholder="https://search.yourdomain.com"
                      value={searxngUrl ?? settings.searxng_url ?? ""}
                      onChange={(e) => setSearxngUrl(e.target.value)}
                    />
                  ) : activeSearch !== "duckduckgo" ? (
                    <Input
                      label="Search API Key"
                      type="password"
                      placeholder={settings.search_key_preview ?? "Enter API key"}
                      value={searchApiKey}
                      onChange={(e) => setSearchApiKey(e.target.value)}
                    />
                  ) : (
                    <Alert tone="info">
                      DuckDuckGo requires no API key and works automatically as default fallback.
                    </Alert>
                  )}

                  <Select
                    label="Page Content Extraction Waterfall"
                    options={EXTRACTOR_OPTIONS}
                    value={activeExt}
                    onChange={(e) => setExtractorProvider(e.target.value)}
                  />
                  {activeExt && (
                    <Input
                      label="Extractor API Key"
                      type="password"
                      placeholder={settings.extractor_key_preview ?? "Enter API key"}
                      value={extractorApiKey}
                      onChange={(e) => setExtractorApiKey(e.target.value)}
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
      <div className="p-6 max-w-4xl">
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
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[var(--text-heading)]">
                      {s.user_agent || "Unknown client"}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      IP: {s.ip_address || "n/a"} · Created {new Date(s.created_at).toLocaleString()}
                    </p>
                  </div>
                  <Button
                    variant="danger-outline"
                    size="sm"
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

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<McpServerConfig>("/mcp", {
        method: "POST",
        body: JSON.stringify({
          name,
          transport,
          url,
          headers: authHeader.trim() ? { Authorization: authHeader.trim() } : null,
          require_approval: requireApproval,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp-servers"] });
      setModalOpen(false);
      setName("");
      setUrl("");
      setAuthHeader("");
      toast.success("MCP server added");
    },
    onError: (err) => toast.error("Failed to add MCP server", err instanceof Error ? err.message : undefined),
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
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setModalOpen(true)}>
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
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setModalOpen(true)}>
                Add MCP Server
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {servers.map((srv) => (
              <Card key={srv.id} hoverable>
                <CardBody className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-medium text-[var(--text-heading)]">
                        {srv.name}
                      </span>
                      <Badge tone="brand">{srv.transport}</Badge>
                      {srv.require_approval && <Badge tone="warning">Click-to-approve</Badge>}
                      <Badge tone="neutral">{srv.tools.length} tools</Badge>
                    </div>
                    <p className="truncate text-xs text-[var(--text-muted)]">{srv.url}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                      loading={discoverMutation.isPending}
                      onClick={() => discoverMutation.mutate(srv.id)}
                    >
                      Discover Tools
                    </Button>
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
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add MCP Server"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button loading={createMutation.isPending} onClick={() => createMutation.mutate()}>
              Save Server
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
            label="Authorization Header (optional, encrypted)"
            type="password"
            placeholder="Bearer ..."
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

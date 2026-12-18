export interface Account {
  id: string;
  email: string;
  display_name: string;
  is_active: boolean;
  is_admin: boolean;
  profile_bio: string | null;
  global_instructions: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  account: Account;
}

export interface RefreshSession {
  id: string;
  family_id: string;
  user_agent: string | null;
  ip_address: string | null;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export type ProviderType = "openai" | "anthropic" | "google" | "mistral" | "openai_compatible";

export interface ProviderConfig {
  id: string;
  provider_type: ProviderType;
  label: string;
  key_preview: string | null;
  has_api_key: boolean;
  base_url: string | null;
  models: string[];
  custom_models: string[];
  enabled_models: string[];
  default_model: string | null;
  active_models: string[];
  is_default: boolean;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface ToolSettings {
  search_provider: string;
  has_search_api_key: boolean;
  search_key_preview: string | null;
  searxng_url: string | null;
  pro_extractor_provider: string | null;
  has_extractor_api_key: boolean;
  extractor_key_preview: string | null;
  embedding_provider_id: string | null;
  embedding_model: string | null;
  image_provider_id: string | null;
  image_model: string | null;
  title_provider_id: string | null;
  title_model: string | null;
}

export interface UsageBreakdownItem {
  key: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: string;
}

export interface UsageDailyItem {
  date: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: string;
}

export interface UsageSummary {
  days: number;
  total_requests: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cached_tokens: number;
  total_reasoning_tokens: number;
  total_cost_usd: string;
  by_model: UsageBreakdownItem[];
  by_provider: UsageBreakdownItem[];
  daily: UsageDailyItem[];
}

export interface Chat {
  id: string;
  title: string;
  agent_id: string | null;
  provider_id: string | null;
  model_id: string | null;
  system_prompt_override: string | null;
  active_leaf_id: string | null;
  is_pinned: boolean;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface MessageAttachment {
  file_id: string;
  filename: string;
  content_type: string;
  category: string;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: "running" | "completed" | "error" | "approval_required" | "denied";
  output?: string;
  duration_ms?: number;
}

export interface ArtifactRecord {
  id: string;
  type: "mermaid" | "html" | "svg" | "markdown" | "code" | "file" | "image";
  title: string;
  content: string;
  language?: string;
  file_id?: string;
}

export interface ChatMessage {
  id: string;
  chat_id: string;
  parent_id: string | null;
  role: "user" | "assistant" | "system";
  content: string;
  reasoning_content: string | null;
  attachments: MessageAttachment[];
  tool_calls: ToolCallRecord[];
  artifacts: ArtifactRecord[];
  provider_type: string | null;
  model_id: string | null;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
  sibling_ids: string[];
  created_at: string;
}

export interface ChatDetail {
  chat: Chat;
  messages: ChatMessage[];
}

export interface StoredFile {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  category: string;
  checksum_sha256: string;
  has_extracted_text: boolean;
  created_at: string;
}

export interface ToolInfo {
  name: string;
  category: string;
  description: string;
  requires_approval: boolean;
}

export interface Agent {
  id: string;
  name: string;
  description: string | null;
  avatar_emoji: string;
  system_prompt: string;
  default_provider_id: string | null;
  default_model_id: string | null;
  temperature: number | null;
  max_tokens: number | null;
  enabled_tools: string[] | null;
  enabled_mcp_ids: string[];
  memory_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface AccountMemory {
  id: string;
  agent_id: string | null;
  content_md: string;
  version: number;
  last_distilled_chat_id: string | null;
  updated_at: string;
}

export interface KnowledgeDocument {
  id: string;
  agent_id: string | null;
  stored_file_id: string;
  title: string;
  chunk_count: number;
  status: string;
  error_message: string | null;
  created_at: string;
}

export interface KnowledgeSearchHit {
  chunk_id: string;
  document_id: string;
  document_title: string;
  chunk_index: number;
  content: string;
  score: number;
}

export interface McpServerConfig {
  id: string;
  name: string;
  transport: "streamable_http" | "sse";
  url: string;
  has_headers: boolean;
  is_enabled: boolean;
  require_approval: boolean;
  tools: { name: string; description?: string }[];
  created_at: string;
  updated_at: string;
}

export interface UsageEvent {
  id: string;
  chat_id: string | null;
  agent_id: string | null;
  provider_type: string;
  model_id: string;
  call_type: string;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  reasoning_tokens: number;
  latency_ms: number;
  estimated_cost_usd: string;
  created_at: string;
}

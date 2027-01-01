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
  model_display_names?: Record<string, string>;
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
  provider_type?: string | null;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  reasoning_tokens?: number;
  estimated_cost_usd: string;
  has_pricing?: boolean;
  input_per_1m_usd?: string | null;
  output_per_1m_usd?: string | null;
  pricing_source?: string | null;
  pricing_source_url?: string | null;
  pricing_source_note?: string | null;
  pricing_fetched_at?: string | null;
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
  unpriced_models_count: number;
  by_model: UsageBreakdownItem[];
  by_provider: UsageBreakdownItem[];
  daily: UsageDailyItem[];
}

export interface ModelPricing {
  id: string;
  model_id: string;
  provider_type: string | null;
  input_per_1m_usd: string;
  output_per_1m_usd: string;
  source: string;
  source_url: string | null;
  source_note: string | null;
  fetched_at: string;
  created_at: string;
  updated_at: string;
}

export interface ModelPricingMutateResponse {
  pricing: ModelPricing;
  updated_events: number;
  updated_jobs: number;
}

export interface ModelPricingDeleteResponse {
  deleted: boolean;
  model_id: string;
  updated_events: number;
  updated_jobs: number;
}

export interface FetchModelPricingResult {
  status: "updated" | "not_found" | "error";
  model_id: string;
  pricing: ModelPricing | null;
  message: string | null;
  updated_events: number;
  updated_jobs: number;
}

export interface FetchAllModelPricingResponse {
  results: FetchModelPricingResult[];
  updated_count: number;
  failed_count: number;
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
  is_default: boolean;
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

export type ResearchJobStatus =
  | "planning"
  | "awaiting_approval"
  | "collecting"
  | "gap_checking"
  | "writing"
  | "completed"
  | "errored"
  | "cancelled";

export type ResearchLogLevel = "info" | "warning" | "error";
export type ResearchLogCategory =
  | "planning"
  | "search"
  | "fetch"
  | "filter"
  | "gap_check"
  | "write"
  | "llm"
  | "retry"
  | "error"
  | "system";

export interface DeepResearchSettings {
  reader_provider_id: string | null;
  reader_model_id: string | null;
  writer_provider_id: string | null;
  writer_model_id: string | null;
  max_gap_rounds: number;
  max_sources_per_round: number;
  max_total_sources: number;
  max_item_retries: number;
  fetch_concurrency: number;
  max_page_chars: number;
  is_configured: boolean;
}

export interface BlueprintSection {
  id: string;
  heading: string;
  description: string;
  key_questions: string[];
}

export interface ResearchBlueprint {
  title: string;
  objective: string;
  sections: BlueprintSection[];
  initial_queries: string[];
  notes: string;
}

export interface ResearchSourceCounts {
  total: number;
  pending: number;
  fetched: number;
  filtered: number;
  skipped: number;
  failed: number;
}

export interface ResearchNote {
  claim: string;
  quote: string;
  date: string;
  section_hint: string;
  relevance: number;
}

export interface ResearchSource {
  id: string;
  job_id: string;
  citation_code: string;
  url: string;
  title: string;
  domain: string;
  query: string;
  snippet: string;
  gap_round: number;
  status: string;
  attempts: number;
  error_message: string | null;
  content_chars: number;
  relevance_score: number;
  extracted_notes_json: ResearchNote[];
  created_at: string;
}

export interface ResearchLog {
  id: string;
  job_id: string | null;
  level: ResearchLogLevel;
  category: ResearchLogCategory;
  message: string;
  duration_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  model_id: string | null;
  details_json: Record<string, unknown> | null;
  created_at: string;
}

export interface CitationAudit {
  total_sources: number;
  cited_codes: string[];
  invalid_codes: string[];
  uncited_codes: string[];
}

export interface ResearchJobSummary {
  id: string;
  title: string;
  prompt: string;
  status: ResearchJobStatus;
  checkpoint_stage: string;
  error_message: string | null;
  cancel_requested: boolean;
  reader_provider_type: string;
  reader_model_id: string;
  writer_provider_type: string;
  writer_model_id: string;
  gap_round: number;
  max_gap_rounds: number;
  max_total_sources: number;
  report_summary: string | null;
  reader_input_tokens: number;
  reader_output_tokens: number;
  writer_input_tokens: number;
  writer_output_tokens: number;
  estimated_cost_usd: string;
  source_counts: ResearchSourceCounts;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ResearchJobDetail extends ResearchJobSummary {
  blueprint_json: ResearchBlueprint | null;
  pending_queries_json: string[];
  report_markdown: string | null;
  citation_audit_json: CitationAudit | null;
  max_sources_per_round: number;
  max_item_retries: number;
  fetch_concurrency: number;
  max_page_chars: number;
  sources: ResearchSource[];
}

export interface ResearchReportSummary {
  id: string;
  title: string;
  prompt: string;
  report_summary: string | null;
  reader_model_id: string;
  writer_model_id: string;
  gap_round: number;
  max_gap_rounds: number;
  source_count: number;
  cited_count: number;
  reader_input_tokens: number;
  reader_output_tokens: number;
  writer_input_tokens: number;
  writer_output_tokens: number;
  estimated_cost_usd: string;
  completed_at: string | null;
  created_at: string;
}

export interface ResearchReportDetail extends ResearchReportSummary {
  report_markdown: string;
  blueprint_json: ResearchBlueprint | null;
  citation_audit_json: CitationAudit | null;
  sources: ResearchSource[];
  log_counts: Record<string, number>;
}

export interface ResearchLogsPage {
  items: ResearchLog[];
  total: number;
  limit: number;
  offset: number;
}

export interface DashboardSpendCard {
  total_requests: number;
  total_cost_display: string;
  avg_cost_per_request_display: string;
  models_used_count: number;
}

export interface DashboardTokenCard {
  total_tokens: number;
  input_tokens: number;
  output_tokens: number;
  input_share_pct: number;
  output_share_pct: number;
}

export interface DashboardConversationsCard {
  total_count: number;
  pinned_count: number;
  agents_count: number;
}

export interface DashboardInfrastructureCard {
  enabled_models_count: number;
  active_providers_count: number;
  knowledge_docs_count: number;
  mcp_servers_count: number;
}

export interface DashboardMemoryStats {
  version_label: string;
  citation_count: number;
}

export interface DashboardDailyActivityItem {
  date: string;
  total_tokens: number;
  estimated_cost_display: string;
  bar_pct: number;
}

export interface DashboardRecentChatItem {
  id: string;
  title: string;
  is_pinned: boolean;
}

export interface DashboardTopModelItem {
  model_id: string;
  display_name: string;
  requests: number;
  bar_pct: number;
}

export interface DashboardAgentItem {
  id: string;
  name: string;
  avatar_emoji: string;
  is_default: boolean;
  tools_label: string;
}

export interface DashboardRecentActivityItem {
  id: string;
  model_id: string;
  display_name: string;
  call_type: string;
  latency_ms: number;
  estimated_cost_display: string;
}

export interface DashboardOverview {
  days: number;
  spend: DashboardSpendCard;
  tokens: DashboardTokenCard;
  conversations: DashboardConversationsCard;
  infrastructure: DashboardInfrastructureCard;
  memory: DashboardMemoryStats;
  daily_activity: DashboardDailyActivityItem[];
  recent_chats: DashboardRecentChatItem[];
  top_models: DashboardTopModelItem[];
  agents: DashboardAgentItem[];
  recent_activity: DashboardRecentActivityItem[];
}

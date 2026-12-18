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

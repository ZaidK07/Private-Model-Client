import type { ProviderConfig } from "@/types/api";

/**
 * Deduplicate and trim model IDs while preserving order.
 */
export function cleanModelIds(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

/**
 * Return all unique models on a provider (custom/special models followed by synced catalog models).
 */
export function getProviderAllModels(provider: ProviderConfig): string[] {
  return cleanModelIds([...(provider.custom_models ?? []), ...(provider.models ?? [])]);
}

/**
 * Return explicitly enabled models for a provider (empty by default until user enables models).
 */
export function getProviderEnabledModels(provider: ProviderConfig): string[] {
  if (Array.isArray(provider.active_models)) {
    return provider.active_models;
  }
  const enabledList = cleanModelIds(provider.enabled_models ?? []);
  if (enabledList.length === 0) {
    return [];
  }
  const all = getProviderAllModels(provider);
  const allowed = new Set(enabledList);
  const active = cleanModelIds([...all.filter((m) => allowed.has(m)), ...enabledList]);
  if (provider.default_model && active.includes(provider.default_model)) {
    return [provider.default_model, ...active.filter((m) => m !== provider.default_model)];
  }
  return active;
}

/**
 * Return the preferred default model for a provider, falling back to its first enabled model.
 */
export function getProviderDefaultModel(provider: ProviderConfig): string {
  const enabled = getProviderEnabledModels(provider);
  if (provider.default_model && enabled.includes(provider.default_model)) {
    return provider.default_model;
  }
  return enabled[0] ?? "";
}

const EXACT_TOKEN_CASE: Record<string, string> = {
  gpt: "GPT",
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  gemma: "Gemma",
  mistral: "Mistral",
  mixtral: "Mixtral",
  codestral: "Codestral",
  pixtral: "Pixtral",
  ministral: "Ministral",
  devstral: "Devstral",
  magistral: "Magistral",
  deepseek: "DeepSeek",
  llama: "Llama",
  qwen: "Qwen",
  qwq: "QwQ",
  glm: "GLM",
  grok: "Grok",
  sonnet: "Sonnet",
  opus: "Opus",
  haiku: "Haiku",
  flash: "Flash",
  pro: "Pro",
  ultra: "Ultra",
  lite: "Lite",
  mini: "Mini",
  nano: "Nano",
  micro: "Micro",
  turbo: "Turbo",
  preview: "Preview",
  instruct: "Instruct",
  thinking: "Thinking",
  reasoning: "Reasoning",
  coder: "Coder",
  vision: "Vision",
  audio: "Audio",
  omni: "Omni",
  vl: "VL",
  ai: "AI",
  llm: "LLM",
  api: "API",
  tts: "TTS",
  stt: "STT",
  hd: "HD",
  xl: "XL",
  exp: "Experimental",
  experimental: "Experimental",
  free: "Free",
};

function cleanProviderDisplayName(rawName: string): string {
  const trimmed = rawName.trim();
  // Strip redundant OpenRouter-style "OpenAI: GPT-4o" provider prefix when keeping it concise.
  const withoutColonPrefix = trimmed.replace(/^[A-Za-z0-9 .-]{2,24}:\s+/, "");
  return withoutColonPrefix || trimmed;
}

/**
 * Convert a raw model ID (e.g. `claude-sonnet-4-20250514`, `gemini-2.5-flash-preview-05-20`,
 * `openai/gpt-4o-mini`) into a clean, human-readable display name without ugly dashes or dates.
 *
 * The raw `modelId` is NEVER altered for API calls or DB keys — this is strictly for display.
 */
export function formatModelDisplayName(
  modelId: string,
  displayNames?: Record<string, string> | null
): string {
  const raw = (modelId ?? "").trim();
  if (!raw) return "";

  // 1. Official provider-supplied or stored display name takes highest priority.
  if (displayNames) {
    const exact = displayNames[raw];
    if (exact && exact.trim()) {
      return cleanProviderDisplayName(exact);
    }
    const low = raw.toLowerCase();
    for (const [k, v] of Object.entries(displayNames)) {
      if (k.toLowerCase() === low && v && v.trim()) {
        return cleanProviderDisplayName(v);
      }
    }
  }

  // 2. Strip namespace prefixes (`models/...`, `openai/...`, `meta-llama/...`).
  let base = raw.split("/").pop() ?? raw;

  // 3. Extract optional tag suffix like `:free`, `:beta`, `:extended`.
  let tagSuffix = "";
  const colonIdx = base.indexOf(":");
  if (colonIdx > 0) {
    const tag = base.slice(colonIdx + 1).trim();
    base = base.slice(0, colonIdx);
    if (tag && !/^\d/.test(tag)) {
      const prettyTag = EXACT_TOKEN_CASE[tag.toLowerCase()] ?? tag[0].toUpperCase() + tag.slice(1);
      tagSuffix = ` (${prettyTag})`;
    }
  }

  // 4. Strip noisy trailing date stamps, `-latest`, and short MM-DD preview dates.
  base = base
    .replace(/-latest$/i, "")
    .replace(/-\d{4}-\d{2}-\d{2}$/, "")
    .replace(/-\d{8}$/, "")
    .replace(/-(?:preview|exp)-\d{2}-\d{2}$/i, (m) => (m.toLowerCase().includes("exp") ? "-exp" : "-preview"))
    .replace(/-\d{4}$/, (m) => {
      // Only strip trailing 4-digit date codes like `-0520` / `-0324`, keep model numbers like `-4096`.
      const digits = m.slice(1);
      const mm = Number(digits.slice(0, 2));
      const dd = Number(digits.slice(2, 4));
      return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 ? "" : m;
    });

  // 5. Merge hyphenated version pairs like `claude-3-5-sonnet` -> `claude-3.5-sonnet`
  //    and `claude-opus-4-1` -> `claude-opus-4.1`, and split stuck names like `qwen2.5`.
  base = base
    .replace(/\b(claude(?:-[a-z]+)?)-(\d)-(\d)\b/gi, "$1-$2.$3")
    .replace(/\b([a-z]+)(\d+\.\d+)\b/gi, (_, word: string, ver: string) =>
      word.toLowerCase() === "gpt" ? `${word}-${ver}` : `${word} ${ver}`
    );

  // 6. Tokenize on dashes/underscores and handle special OpenAI naming cleanly (`GPT-4o`, `o3`).
  const rawTokens = base.split(/[-_\s]+/).filter(Boolean);
  const formatted: string[] = [];

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    const low = tok.toLowerCase();

    // Combine `gpt` + version token (`4o`, `4.1`, `5`, `3.5`) into `GPT-4o`, `GPT-4.1`, `GPT-5`.
    if (low === "gpt" && i + 1 < rawTokens.length && /^\d+(?:\.\d+)?[a-z]?$/i.test(rawTokens[i + 1])) {
      formatted.push(`GPT ${rawTokens[i + 1].toLowerCase()}`);
      i += 1;
      continue;
    }

    // OpenAI o-series (`o1`, `o3`, `o4`) stays lowercase `o`.
    if (/^o\d+[a-z]*$/i.test(low)) {
      formatted.push(low);
      continue;
    }

    // Parameter sizes like `70b`, `8b`, `32b`, `1.5b` -> `70B`, `8B`, `32B`, `1.5B`.
    if (/^\d+(?:\.\d+)?b$/i.test(low)) {
      formatted.push(low.toUpperCase());
      continue;
    }

    // Version tags like `v3`, `v2.5`, `r1`, `r2` -> `v3`, `v2.5`, `R1`.
    if (/^r\d+$/i.test(low)) {
      formatted.push(low.toUpperCase());
      continue;
    }
    if (/^v\d+(?:\.\d+)?$/i.test(low)) {
      formatted.push(low);
      continue;
    }

    // Known brand/word casing.
    const known = EXACT_TOKEN_CASE[low];
    if (known) {
      formatted.push(known);
      continue;
    }

    // Plain numbers / versions (`2.5`, `4`, `3.7`).
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      formatted.push(tok);
      continue;
    }

    // Default Title Case.
    formatted.push(tok.charAt(0).toUpperCase() + tok.slice(1));
  }

  return `${formatted.join(" ")}${tagSuffix}`.trim() || raw;
}

/**
 * Merge official `model_display_names` maps from all configured providers.
 */
export function buildProviderDisplayNameMap(
  providers: ProviderConfig[] | undefined
): Record<string, string> {
  const merged: Record<string, string> = {};
  if (!providers) return merged;
  for (const p of providers) {
    if (!p.model_display_names) continue;
    for (const [k, v] of Object.entries(p.model_display_names)) {
      if (k && v && !merged[k]) {
        merged[k] = v;
      }
    }
  }
  return merged;
}

/**
 * Compute collision-free display labels for a list of model IDs.
 * If two distinct raw IDs format to the same pretty name (e.g. two dated snapshots),
 * append a short distinguishing suffix so dropdowns remain unambiguous.
 */
export function getUniqueModelDisplayMap(
  modelIds: string[],
  displayNames?: Record<string, string> | null
): Record<string, string> {
  const uniqueIds = cleanModelIds(modelIds);
  const baseNames = new Map<string, string>();
  const counts = new Map<string, number>();

  for (const id of uniqueIds) {
    const label = formatModelDisplayName(id, displayNames);
    baseNames.set(id, label);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  const out: Record<string, string> = {};
  for (const id of uniqueIds) {
    const label = baseNames.get(id) ?? id;
    if ((counts.get(label) ?? 0) > 1) {
      const dateMatch = id.match(/(\d{4}-\d{2}-\d{2}|\d{8}|\d{2}-\d{2})$/);
      const suffix = dateMatch ? dateMatch[1] : id.split("/").pop() ?? id;
      out[id] = `${label} (${suffix})`;
    } else {
      out[id] = label;
    }
  }
  return out;
}

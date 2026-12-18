# PMC (Private Model Client) — V1 Architecture & Implementation Plan

> **Goal:** An open-source, multi-user, self-hostable AI model client built on **PostgreSQL (`pgvector`) + SQLAlchemy + FastAPI** and **React + TypeScript**, delivering SaaS-grade tenant isolation, encrypted BYOK provider keys, ultra-reliable web extraction, living memory + RAG, and polished tool-driven chat.

---

## 1. Open-Source & Security Baseline

1. **Zero Secrets in Repo:**
   - `.gitignore` excludes `.env*` (except `.env.example`), keys/certs, DB volumes, local storage, caches, and build outputs.
   - `.env.example` documents required environment variables (`DATABASE_URL`, `JWT_SECRET_KEY`, `MASTER_ENCRYPTION_KEY`, `S3_*`, `ALLOW_SELF_REGISTRATION`, etc.) with safe placeholder values only.
2. **Encryption at Rest:**
   - All provider API keys, search/extractor API keys, and MCP server auth headers/tokens are encrypted using **AES-256-GCM** (per-record random 96-bit nonce, HKDF-derived subkey from `MASTER_ENCRYPTION_KEY` + `account_id` AAD binding).
   - Plaintext secrets are never returned by API responses after saving (masked preview only) and never written to application logs.
3. **SSRF & Storage Protection:**
   - Web fetchers resolve DNS first and block loopback (`127.0.0.0/8`, `::1`), RFC1918 private subnets, link-local / cloud metadata (`169.254.169.254`), and non-HTTP(S) schemes before opening any socket or Playwright navigation.
   - All user uploads, Agent knowledge docs, generated images, and generated export files live inside a **private S3 bucket** under `accounts/{account_id}/...` and are served only through auth-checked endpoints or short-lived presigned URLs.

---

## 2. Multi-User Auth & SQLAlchemy-Level Tenant Isolation

### 2.1 Authentication (Industry-Standard JWT)
- **`accounts` table:** `id` (UUID PK), `email` (unique), `display_name`, `password_hash` (**Argon2id**), `is_active`, `is_admin`, `created_at`, `updated_at`.
- **Tokens:**
  - Short-lived **JWT Access Token** (`15 min`, HS256/EdDSA) containing `sub` (`account_id`), `jti`, `iat`, `exp`.
  - **Rotating Refresh Token** (`7–30 days`) stored hashed (`SHA-256`) in `refresh_sessions` (tracks device/user-agent, `revoked_at`, `replaced_by_id` to detect replay attacks and revoke token family on reuse).
- **Registration Control:** `ALLOW_SELF_REGISTRATION` flag in settings/env so instances can run open like SaaS or closed/invite-only.

### 2.2 Automatic Tenant Isolation (Below Route Layer)
No endpoint relies on manually remembering `.where(Model.account_id == user.id)`:
- **Request Context:** FastAPI auth dependency sets a Python `ContextVar[UUID | None]` (`current_account_id`) for the duration of the request.
- **`TenantMixin`:** Every tenant-owned SQLAlchemy model inherits `TenantMixin` (`account_id: Mapped[UUID]` non-null, indexed FK to `accounts.id`).
- **ORM Read/Update/Delete Enforcement (`do_orm_execute`):**
  - Global SQLAlchemy session listener intercepts every ORM `SELECT`, `UPDATE`, and `DELETE` and attaches `with_loader_criteria(TenantMixin, lambda cls: cls.account_id == account_id, include_aliases=True)`.
  - If `current_account_id` is `None` and the query does **not** explicitly pass `execution_options(include_all_tenants=True)` (strictly restricted to auth/login/background system lookup), raise a hard `TenantContextMissingError` (fail-closed).
- **ORM Write Guard (`before_flush`):**
  - Automatically stamps `account_id` onto newly created `TenantMixin` instances.
  - Raises `TenantViolationError` if any dirty/deleted/new object has an `account_id` mismatch with `current_account_id`.
- **Defense-in-Depth (PostgreSQL RLS):**
  - Database dependency executes `SET LOCAL app.current_account_id = '<uuid>'` inside each transaction, paired with PostgreSQL Row-Level Security policies on tenant tables so even raw SQL cannot leak across accounts.

---

## 3. Model Providers & Unified LangChain Core

### 3.1 Supported Providers (V1)
- **OpenAI** (`langchain-openai`)
- **Anthropic** (`langchain-anthropic`)
- **Google Gemini** (`langchain-google-genai`)
- **Mistral** (`langchain-mistralai`)
- **OpenAI-Compatible Custom Endpoints** (`langchain-openai` with custom `base_url` — covers OpenRouter, Ollama, LM Studio, Groq, DeepSeek, vLLM, etc., plus optional `/models` discovery).

### 3.2 Normalized `ProviderAdapter` & LangGraph Loop
- Common LangChain factory in `Backend/app/common/llm.py` constructs `BaseChatModel` instances from decrypted account provider configs.
- Normalizes provider differences (reasoning/thinking chunks, tool-call deltas, usage metadata) into a unified internal stream event schema over **SSE**:
  - `run_started`, `thinking_delta`, `text_delta`, `tool_call_started`, `tool_call_result`, `approval_required`, `artifact_created`, `usage_recorded`, `title_updated`, `run_completed`, `error`.
- **LangGraph Agent Loop:** ReAct/tool-calling state graph with configurable `max_steps` (default 15), per-tool timeout guards, and parallel tool execution when safe.

### 3.3 Conversation Tree & Multimodal Inputs
- **Message Tree (`parent_message_id`):** Supports message editing, regeneration, and **conversation branching** while keeping every branch intact.
- **Auto Title Generation:** Background/post-first-turn concise title generation (logged as a usage event).
- **Multimodal & Document Pipeline (`Backend/app/common/parsing.py`):**
  - **Images:** Passed natively as vision content blocks (or stored in S3 with secure thumbnails).
  - **Audio:** Passed natively to audio-capable models or auto-transcribed via configured provider transcription API (e.g., OpenAI Whisper / Gemini) so any model can reason over audio.
  - **Documents (PDF, DOCX, PPTX, CSV, XLSX, TXT, MD, JSON, Code):** Extracted cleanly into structured text/markdown/tables for immediate chat context and/or chunked for Knowledge/inspection tools.

### 3.4 Complete Token & Usage Ledger
- `usage_events` table (`TenantMixin`) logs **every** LLM invocation (chat turns, tool-loop steps, auto-title, memory distillation, image generation, embeddings):
  - `provider`, `model_id`, `call_type`, `input_tokens`, `output_tokens`, `cached_tokens`, `reasoning_tokens`, `latency_ms`, `estimated_cost_usd`, `chat_id`, `agent_id`, `created_at`.
- Powers the **Usage Dashboard** (daily trends, breakdowns by model/provider/agent, cost & token summaries).

---

## 4. Agents, Custom Instructions, Living Memory & Hybrid RAG

### 4.1 Three-Tier Instructions
1. **Account-Level Defaults:** User's global profile ("About me") + response style instructions.
2. **Agents / Personas (`agents` table):** Name, description, icon/color, system prompt, default provider + model, model parameters (`temperature`, `top_p`, `max_tokens`, `reasoning_effort`), enabled tool whitelist, attached Knowledge Base & MCP servers.
3. **Per-Chat Overrides:** Switch model/agent or add thread-specific instructions at any time.

### 4.2 Gemini-Style Living Markdown Memory (with Chat Citations)
- **`account_memories` table (`TenantMixin`):** Stores a structured living Markdown document (`content_md`, `version`, `updated_at`) per account (and optional per-agent memory notes), viewable and directly editable by the user in the **Memory & Knowledge** page.
- **Background Distillation:** After meaningful conversations (or on explicit user/agent request), a memory consolidator updates relevant sections (User Profile, Preferences, Active Projects, Key Decisions, Reference Facts) and appends explicit citations:
  - Example format: `[chat:<chat_uuid> | "Architecture Review" | 2026-12-18]`
- **On-Demand Chat Recall Tools:**
  - `search_past_chats(query, limit)` using PostgreSQL `tsvector` FTS + trigram matching across chat titles and messages.
  - `read_chat_excerpt(chat_id, start_index, limit)` so when a memory citation points to a past thread, the agent retrieves the exact messages cleanly without lossy guesswork.

### 4.3 Hybrid Knowledge RAG (`pgvector` + Postgres FTS)
- **Agent Knowledge Bases (`knowledge_documents`, `knowledge_chunks`):**
  - Uploaded files stored in private S3, parsed, chunked with overlap, and indexed with both `tsvector` (keyword FTS) and `VECTOR` (`pgvector`) embeddings.
  - Embeddings use the user's configured BYOK embedding model (OpenAI, Gemini, Mistral, or OpenAI-compatible/Ollama). If no embedding model is configured, search gracefully degrades to Postgres FTS + trigram ranking.
  - `search_knowledge(query, agent_id)` combines vector cosine similarity + FTS via Reciprocal Rank Fusion (RRF) for high-precision retrieval.

---

## 5. Practical Tool Suite & Ultra-Reliable Web Extraction

All tools live in `Backend/app/tools/` as clean, single-purpose Python functions wrapped with LangChain `@tool` schemas and uniform structured JSON outputs + citations.

### 5.1 Web Search (`web_search`)
- Pluggable multi-provider cascade configured in Settings:
  - Optional BYOK providers: **Tavily, Brave Search, Serper, Exa, SearXNG**.
  - **Zero-config built-in fallback:** **DuckDuckGo** so search works immediately out of the box.

### 5.2 Ultra-Reliable Page Content Extraction (`fetch_webpage`, `read_page_chunk`, `find_in_page`)
Designed so pages are extracted cleanly and accurately across modern static, SPA, and document URLs:
1. **Stage 1 — Fast HTTP/2 + MIME Routing:**
   - `httpx` with realistic browser headers, redirects with SSRF re-validation on every hop, and strict timeouts.
   - Non-HTML targets (`application/pdf`, DOCX, CSV, JSON, plain text, XML/RSS) route directly to our structured document parsers.
   - HTML targets pass through **`trafilatura` + `readability-lxml` → clean Markdown** plus metadata extraction (title, author, published date, canonical URL, JSON-LD/OpenGraph fallback, outbound links).
2. **Stage 2 — Automatic Headless Browser Escalation (Playwright Chromium):**
   - Triggered automatically whenever Stage 1 produces an empty/low-signal result, SPA shell (`#root`, `#app`, `__NEXT_DATA__` with sparse text), `<noscript>` warning, or soft JS challenge.
   - Waits for network/DOM settle, scrolls to trigger lazy content, dismisses common cookie/overlay clutter, extracts rendered DOM text (including main content heuristics + structured tables/lists) into clean Markdown.
3. **Stage 3 — Optional Pro Extractor Fallback:**
   - Optional user-configured **Jina Reader / Firecrawl** key for heavily protected targets.
4. **Quality Gate & Explicit Failure Reporting:**
   - Extracted content is scored for boilerplate/placeholder ratio; if a page genuinely requires human login or an interactive CAPTCHA/anti-bot verification after all legitimate extraction stages, the tool returns an explicit `EXTRACTION_BLOCKED` reason so the agent never hallucinates missing content.
5. **Context-Safe Reading:**
   - Short-lived page cache per account/session + `read_page_chunk` & `find_in_page` so long articles/docs don't overflow the context window.

### 5.3 Built-In Practical Tools (V1)
- **File Generation (`create_file`):** Generates downloadable **CSV, XLSX, PDF, DOCX, Markdown, JSON** files, uploads to private S3, and emits a clean download card in chat.
- **YouTube & Research:**
  - `youtube_transcript(url)` (video metadata + timestamped/clean transcript).
  - `wikipedia_search` / `wikipedia_page`.
  - `arxiv_search` (paper metadata, abstracts, PDF links).
- **Precision Math & Time:**
  - `calculator(expression)` (exact/SymPy evaluation, equation solving, statistics).
  - `datetime_timezone(action, ...)` (current UTC/local time, timezone conversions, date deltas).
- **Diagrams & Visual Artifacts (`create_artifact`):**
  - Clean structured creation of **Mermaid diagrams**, **SVG**, **interactive HTML**, **Markdown reports**, and **code artifacts** rendered in a dedicated **Artifact Drawer** (zoom/pan, copy, export SVG/PNG/file).
- **Image Generation (`generate_image`):**
  - Calls user's configured OpenAI or Gemini image model, stores PNG in private S3, and displays inline in chat.
- **Memory & Recall:** `read_memory`, `update_memory`, `search_past_chats`, `read_chat_excerpt`, `search_knowledge`.
- **MCP Client (Settings + Per-Agent):**
  - Connect external **Model Context Protocol (MCP)** servers (Streamable HTTP / SSE), inspect available tools, and bind them to account/agents.
- **Tool Approval Mode:**
  - Read-only tools run automatically; sensitive or state-changing tools (e.g., MCP write actions, optional external mutations) pause the LangGraph run with an inline **Approve / Deny** card in chat.

---

## 6. Backend Architecture (`Backend/`)

Strict Flask-RESTful-inspired separation of concerns: **Routers handle HTTP/auth only → Services handle business logic → Common helpers hold all shared infrastructure → Tools hold clean standalone functions.**

```text
Backend/
├── alembic/                    # Database migrations
├── alembic.ini
├── pyproject.toml              # Dependencies, ruff, pytest config
├── .env.example
└── app/
    ├── main.py                 # FastAPI app, CORS, lifespan, router registration
    ├── config.py               # Pydantic Settings
    ├── common/                 # Shared reusable infrastructure (NO duplicated logic)
    │   ├── db.py               # Async engine, sessionmaker, Base
    │   ├── tenant.py           # TenantMixin, ContextVar, do_orm_execute, before_flush, RLS helper
    │   ├── security.py         # JWT issue/verify, Argon2id hashing, token hashing
    │   ├── crypto.py           # AES-256-GCM envelope encryption for BYOK secrets
    │   ├── s3.py               # Private S3 async client (upload, presign, stream, delete)
    │   ├── llm.py              # LangChain BaseChatModel / Embeddings factory & pricing table
    │   ├── sse.py              # Unified SSE event formatting & stream helpers
    │   ├── parsing.py          # PDF, DOCX, PPTX, CSV, XLSX, Audio extraction helpers
    │   ├── ssrf.py             # DNS & IP range validator for safe external fetches
    │   └── exceptions.py       # Domain & HTTP exception handlers
    ├── tools/                  # Pure function tools + LangChain @tool bindings
    │   ├── registry.py         # Tool catalog, metadata, approval policy classification
    │   ├── web_search.py       # Multi-provider search + DDG fallback
    │   ├── web_extract.py      # Multi-stage HTTP -> Playwright -> Pro extractor + chunking
    │   ├── files.py            # create_file -> S3 export (CSV/XLSX/PDF/DOCX/MD/JSON)
    │   ├── research.py         # youtube_transcript, wikipedia, arxiv_search
    │   ├── math_time.py        # SymPy calculator, datetime_timezone
    │   ├── diagrams.py         # create_artifact (Mermaid/SVG/HTML/Code/Report)
    │   ├── image_gen.py        # generate_image -> S3
    │   ├── memory.py           # read_memory, update_memory, search_past_chats, read_chat_excerpt, search_knowledge
    │   └── mcp_bridge.py       # Dynamic MCP tool adapter + approval wrapper
    └── modules/                # Domain modules (router.py -> service.py -> models.py -> schemas.py)
        ├── auth/               # Register, login, refresh rotation, logout, me
        ├── accounts/           # Account profile, global instructions, sessions
        ├── providers/          # Encrypted provider keys, OpenAI-compatible endpoints, model list
        ├── agents/             # Agent CRUD, system prompts, tool permissions
        ├── chats/              # Chat threads, message tree, SSE streaming endpoint, branching, approvals
        ├── files/              # S3 upload/download proxy, multimodal attachment metadata
        ├── memory/             # Living Markdown memory CRUD + background distillation
        ├── knowledge/          # Agent Knowledge Base docs + pgvector/FTS indexing
        ├── mcp/                # User MCP server configs & health/tool discovery
        └── usage/              # Usage ledger queries & dashboard aggregations
```

---

## 7. Frontend Architecture (`Frontend/`)

### 7.1 Design Language & Strict Component-First Rule
- **Visual Direction:** Clean, crisp SaaS workspace inspired by modern enterprise UI polish (strictly as a design reference, built cleanly from scratch for AI chat in React + TS + Tailwind):
  - **Light & Dark theme** via CSS variables (`--bg-canvas`, `--bg-surface`, `--bg-elevated`, `--border-subtle`, `--brand-primary: #0A6EBD`, `--brand-active: #0A5A9A`, `--accent-success: #4CAF50`, `--text-primary`, `--text-muted`).
  - Crisp typography (`Inter` / `Plus Jakarta Sans` + `JetBrains Mono` for code), pill-shaped action controls where appropriate, structured surface cards, smooth shimmer skeleton loaders, clean toggles, and distraction-free reading widths.
- **Strict UI-First Component Rule (Mandatory):**
  - Every UI primitive (`Button`, `IconButton`, `Input`, `Textarea`, `Select`, `Switch`, `Checkbox`, `Badge`, `Card`, `Modal`, `Drawer`, `Tabs`, `DropdownMenu`, `Tooltip`, `Skeleton`, `EmptyState`, `Toast`, `Avatar`) **must** be built first in `Frontend/src/components/ui/`.
  - Every domain-shared widget (`MarkdownRenderer`, `CodeBlock`, `MermaidViewer`, `ThinkingBlock`, `ToolCallCard`, `ToolApprovalCard`, `ArtifactDrawer`, `ModelSelector`, `AttachmentChip`, `ChartCard`) lives in `Frontend/src/components/shared/`.
  - Feature pages (`Frontend/src/features/...`) **only import and compose** components from `components/ui/` and `components/shared/` — zero ad-hoc inline buttons, inputs, modals, or duplicate styles.

### 7.2 Frontend Structure & Pages
```text
Frontend/src/
├── styles/
│   └── tokens.css              # Light/dark CSS variables, typography, shimmer keyframes
├── components/
│   ├── ui/                     # Core design-system primitives (Button, Input, Modal, Drawer, Switch, etc.)
│   └── shared/                 # Polished AI/domain widgets (MarkdownRenderer, ToolCallCard, MermaidViewer, etc.)
├── lib/
│   ├── api.ts                  # Auth-aware HTTP client with automatic JWT refresh
│   ├── sse.ts                  # Typed SSE stream parser
│   └── theme.ts                # Theme provider & helpers
├── stores/                     # Zustand stores (authStore, chatStreamStore, uiStore)
└── features/
    ├── auth/                   # Login & Register
    ├── chat/                   # Sidebar history/search, streaming chat, branching, composer, ArtifactDrawer
    ├── agents/                 # Agents Studio (prompts, params, tools, knowledge files)
    ├── memory/                 # Living Markdown Memory editor (clickable chat citations) + Knowledge view
    ├── usage/                  # Usage & Cost Analytics Dashboard
    └── settings/               # Provider API keys, Search/Extractor keys, Embeddings, MCP servers, Security
```

---

## 8. Infrastructure & Local Dev (`docker-compose.yml` & `run.sh`)

- **`docker-compose.yml`:** Provisions **PostgreSQL 16 + `pgvector`** and **RustFS** (local S3-compatible object storage with persistent Docker volumes) so open-source contributors can run the full stack with zero cloud dependencies.
- **`run.sh`:** Single command to check `.env`, start infra containers (if needed), run Alembic migrations, and launch FastAPI (`uvicorn` on port `4904`) + Vite (`npm run dev` on port `4905`) cleanly.

---

## 9. Phased Implementation Order (Post-Approval)

1. **Phase 1 — Foundation & Tenant Core:** Repo scaffolding (`docker-compose.yml`, `.env.example`, `pyproject.toml`), `common/db.py`, `common/tenant.py` (`do_orm_execute` + `before_flush` + RLS), `common/security.py`, `common/crypto.py`, `common/s3.py`, Alembic setup, `auth` & `accounts` modules.
2. **Phase 2 — Providers, Files & Frontend UI Kit:** `providers`, `files`, `usage` backend modules + `Frontend` design tokens, `components/ui/` registry, Auth pages, and Settings (API keys + Search/Extractor + Embeddings).
3. **Phase 3 — Core Chat, Streaming & Branching:** `chats` module, `common/llm.py`, `common/sse.py`, `common/parsing.py`, SSE streaming chat UI, `MarkdownRenderer`, `ThinkingBlock`, multimodal composer, message editing/branching, auto-title.
4. **Phase 4 — Ultra-Reliable Web & Practical Tools:** `Backend/app/tools/` (`web_search`, `web_extract` with Playwright + SSRF guard, `files`, `research`, `math_time`, `diagrams`, `image_gen`), LangGraph tool loop, `ToolCallCard`, `ArtifactDrawer` (`MermaidViewer`), `ToolApprovalCard`.
5. **Phase 5 — Agents, Living Memory, Hybrid RAG & MCP:** `agents`, `memory` (Markdown distillation + `[chat:...]` citations + recall tools), `knowledge` (`pgvector` + FTS hybrid), `mcp` client + approval flow, Usage Dashboard, and `run.sh` end-to-end verification.

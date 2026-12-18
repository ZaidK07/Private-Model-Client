# Changelog

All notable changes to **PMC (Private Model Client)** are documented in this file.

## [Unreleased]

### Added
- **Multi-user Authentication & Tenant Isolation:** JWT auth with Argon2id password hashing, rotating refresh sessions with reuse detection, pure ASGI `TenantContextMiddleware`, SQLAlchemy `TenantMixin` (`do_orm_execute` + `before_flush`), and PostgreSQL RLS policies.
- **Encrypted BYOK Provider Vault:** AES-256-GCM per-account envelope encryption for OpenAI, Anthropic, Google Gemini, Mistral, and OpenAI-Compatible endpoints with live model discovery and LangChain unified bindings.
- **Streaming Chat & Branching:** SSE event stream (`thinking_delta`, `text_delta`, `tool_call_started`, `tool_call_result`, `artifact_created`, `approval_required`, `usage_recorded`, `title_updated`), tree-structured `parent_id` editing/regeneration branches, and automatic title generation.
- **Multimodal & Document Parsing:** Private S3-compatible upload/download storage (`rustfs/rustfs` locally) with extraction for images, audio, PDF, DOCX, PPTX, CSV/XLSX, Markdown, and source code.
- **Practical Tool Suite & Multi-Stage Web Extraction:** Web search (Tavily, Brave, Serper, Exa, SearXNG, DuckDuckGo fallback), SSRF-guarded multi-stage page extractor (HTTP/2 + Trafilatura + automatic Playwright headless Chromium escalation), `create_file`, `create_artifact` (Mermaid/SVG/HTML/MD/code), `youtube_transcript`, `wikipedia_lookup`, `arxiv_search`, SymPy `calculator`, `datetime_timezone`, and `generate_image`.
- **Agents Studio, Living Memory, Hybrid RAG & MCP:** Custom Agents with per-agent prompts and tool permissions, Gemini-style Living Markdown Memory with clickable `[chat:uuid]` citations and recall tools, PostgreSQL `pgvector` + FTS Reciprocal Rank Fusion (`RRF`) RAG, and external MCP server discovery with click-to-approve execution.
- **Workspace Dashboard & Analytics:** Enterprise React + TypeScript UI-first component system featuring Workspace Overview (`/dashboard`), Usage & Cost Analytics (`/usage`), custom portal `Select`, `DatePicker`, and `ConfirmDialog` components, and persistent Docker Compose services.

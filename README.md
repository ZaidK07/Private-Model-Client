# PMC (Private Model Client)

**PMC** is an open-source, multi-user, self-hostable AI workspace and chat client. Bring your own API keys from leading model providers and interact through a unified, tool-capable interface with strict per-account data isolation.

## What PMC Provides

- **Multi-User SaaS Isolation:** JWT authentication (Argon2id + rotating refresh sessions with reuse detection) and automatic tenant isolation enforced at the SQLAlchemy ORM layer (`do_orm_execute`, `before_flush`, plus PostgreSQL RLS policies).
- **Encrypted BYOK Key Vault:** Store API keys for **OpenAI, Anthropic, Google Gemini, Mistral**, and **OpenAI-Compatible** endpoints (OpenRouter, Ollama, LM Studio, Groq, DeepSeek, vLLM) encrypted at rest with per-account AES-256-GCM envelopes.
- **Workspace Dashboard & Analytics:** Real-time Workspace Overview (`/dashboard`), Usage & Cost Analytics (`/usage`), and structured chat/agent/knowledge insights.
- **Unified LangChain + LangGraph Engine:** Consistent SSE streaming, reasoning/thinking blocks, message branching & regeneration, auto-titling, and full token/cost tracking per account.
- **Custom Agents & Instructions:** Account-level instructions, custom Agents/Personas with per-agent prompts, model parameters, tool permissions, and Knowledge Bases.
- **Living Markdown Memory & Hybrid RAG:** Gemini-style persistent Markdown memory with clickable `[chat:...]` citations, past-chat search/excerpt recall, plus PostgreSQL `pgvector` + full-text hybrid RAG (`RRF`).
- **Practical Tool Suite:**
  - Multi-provider **Web Search** (Tavily, Brave, Serper, Exa, SearXNG, with zero-config DuckDuckGo fallback).
  - Multi-stage **Page Content Extraction** (HTTP/2 + document routing + `trafilatura`/`readability` + automatic Playwright headless browser escalation + SSRF protection).
  - **File Generation** & attachments stored in a **private S3-compatible bucket**.
  - **YouTube transcripts, Wikipedia, arXiv**, exact **SymPy calculator & time/timezone converter**, **image generation**, **Mermaid/HTML/SVG diagrams & artifacts**, and **MCP (Model Context Protocol)** server connections in Settings with click-to-approve gating.
- **Multimodal Inputs:** Images, audio (native Gemini or Whisper transcription fallback), and documents (PDF, DOCX, PPTX, CSV/XLSX, Markdown, code).

## Tech Stack

- **Backend:** Python 3.11+, FastAPI, SQLAlchemy (async), PostgreSQL + `pgvector`, Alembic, LangChain & LangGraph, Playwright, S3-compatible storage (`aioboto3`/`boto3`)
- **Frontend:** React, TypeScript, Vite, Tailwind CSS

## Quick Start

1. Ensure Docker (for PostgreSQL `pgvector` + RustFS private S3) or external PostgreSQL/S3 instances are available.
2. Review and customize `Backend/.env` (created automatically from `Backend/.env.example` on first run — **replace `JWT_SECRET_KEY`, `MASTER_ENCRYPTION_KEY`, and storage credentials before deploying**).
3. Run the development launcher:

```bash
./run.sh
```

- **Backend API:** `http://127.0.0.1:4904`
- **Frontend App:** `http://127.0.0.1:4905`

## Repository Layout

```text
PMC/
├── Backend/        # Modular FastAPI + SQLAlchemy backend & tools
├── Frontend/       # React + TypeScript UI-first frontend
├── Docs/           # Architecture & V1 planning documents
├── .github/        # Issue templates, PR template, and CI workflow
├── docker-compose.yml
├── run.sh          # Local development runner (Backend :4904, Frontend :4905)
├── .gitignore      # Open-source safe ignore rules
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
├── CHANGELOG.md
├── LICENSE         # GNU General Public License v3.0
└── README.md
```

## Documentation & Community

- [Architecture & V1 Specification](Docs/V1_PLAN.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Changelog](CHANGELOG.md)
- [License (GNU GPL v3)](LICENSE)

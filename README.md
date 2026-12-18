# PMC (Private Model Client)

**PMC** is an open-source, multi-user, self-hostable AI workspace and chat client. Bring your own API keys from leading model providers and interact through a unified, tool-capable interface with strict per-account data isolation.

## What PMC Provides (V1)

- **Multi-User SaaS Isolation:** JWT authentication (access + rotating refresh tokens) with automatic tenant isolation enforced at the SQLAlchemy ORM layer (`account_id` scoping by default across queries and writes).
- **Encrypted BYOK Key Vault:** Store API keys for **OpenAI, Anthropic, Google Gemini, Mistral**, and **OpenAI-Compatible** endpoints (OpenRouter, Ollama, LM Studio, Groq, DeepSeek, vLLM) encrypted at rest with AES-256-GCM.
- **Unified LangChain + LangGraph Engine:** Consistent SSE streaming, reasoning/thinking blocks, message branching & regeneration, auto-titling, and full token/cost tracking per account.
- **Custom Agents & Instructions:** Account-level instructions, custom Agents/Personas with per-agent prompts, model parameters, tool permissions, and Knowledge Bases.
- **Living Markdown Memory & Hybrid RAG:** Gemini-style persistent Markdown memory with clickable `[chat:...]` citations, past-chat search/excerpt recall, plus PostgreSQL `pgvector` + full-text hybrid RAG for Agent Knowledge Bases.
- **Practical Tool Suite:**
  - Multi-provider **Web Search** (Tavily, Brave, Serper, Exa, SearXNG, with zero-config DuckDuckGo fallback).
  - Multi-stage **Page Content Extraction** (HTTP/2 + document routing + `trafilatura`/`readability` + automatic Playwright headless browser escalation + SSRF protection).
  - **File Generation** & attachments stored in a **private S3-compatible bucket**.
  - **YouTube transcripts, Wikipedia, arXiv**, exact **calculator & time/timezone converter**, **image generation**, **Mermaid/HTML/SVG diagrams & artifacts**, and **MCP (Model Context Protocol)** server connections with click-to-approve gating for sensitive tools.
- **Multimodal Inputs:** Images, audio (native or transcribed), and documents (PDF, DOCX, PPTX, CSV/XLSX, Markdown, code).

## Tech Stack

- **Backend:** Python, FastAPI, SQLAlchemy (async), PostgreSQL + `pgvector`, Alembic, LangChain & LangGraph, Playwright, S3-compatible storage (`boto3`/`aioboto3`)
- **Frontend:** React, TypeScript, Vite, Tailwind CSS

## Repository Layout

```text
PMC/
├── Backend/        # Modular FastAPI + SQLAlchemy backend & tools
├── Frontend/       # React + TypeScript UI-first frontend
├── Docs/           # Architecture & V1 planning documents
├── run.sh          # Local development runner
├── .gitignore      # Open-source safe ignore rules
└── README.md
```

> **Status:** V1 architecture & specification finalized in [Docs/V1_PLAN.md](Docs/V1_PLAN.md). Implementation begins next.

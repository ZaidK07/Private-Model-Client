# Contributing to PMC (Private Model Client)

Thank you for helping improve PMC! Whether you are fixing a bug, adding a tool, improving UI components, or refining documentation, this guide outlines how the codebase is organized and how to verify your changes.

## Local Development Setup

### Prerequisites
- **Python 3.11+** (`/opt/homebrew/bin/python3.11` recommended on macOS)
- **Node.js 20+** and **npm**
- **Docker** (for PostgreSQL + `pgvector` and RustFS S3-compatible storage)

### 1. Start Backing Services
```bash
docker compose up -d
```

### 2. Configure Environment Variables
Copy the sample backend environment file on first setup (or let `./run.sh` do this automatically):
```bash
cp Backend/.env.example Backend/.env
```
Never commit `.env` files, API keys, or local credentials.

### 3. Run Database Migrations & Start Dev Servers
```bash
./run.sh
```
- **Backend API:** `http://127.0.0.1:4904` (FastAPI with `--reload-dir app`)
- **Frontend App:** `http://127.0.0.1:4905` (Vite with HMR and `/api` proxy to `:4904`)

Manual commands if running services separately:
```bash
# Backend
cd Backend
python3.11 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/playwright install chromium
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 4904 --reload --reload-dir app

# Frontend
cd Frontend
npm install
npm run dev -- --port 4905 --host
```

## Architecture & Coding Conventions

### Backend (`Backend/app/`)
- **Modular Layout:** Domain features live under `Backend/app/modules/<domain>/` (`models.py`, `schemas.py`, `service.py`, `router.py`).
  - Keep HTTP `router.py` handlers thin (validation, auth dependency, delegating to `service.py`).
  - Put domain business logic in `service.py`.
- **Shared Infrastructure (`Backend/app/common/`):** Database, tenant isolation, cryptography, S3 client, SSRF guard, LLM factory, parsing helpers, and LangGraph loop live here so modules reuse common helpers rather than duplicating code.
- **Standalone Tools (`Backend/app/tools/`):** Every tool is written as a pure standalone function and registered in `Backend/app/tools/registry.py`.
- **Tenant Isolation:** User-owned models inherit `TenantMixin` (`account_id`). Automatic ORM filtering (`do_orm_execute`, `before_flush`) and PostgreSQL RLS handle tenant boundaries — do not bypass `bind_tenant_context`.

### Frontend (`Frontend/src/`)
- **Strict UI-First Component Registry:** All reusable UI primitives (`Button`, `Input`, `Select`, `DatePicker`, `Modal`, `ConfirmDialog`, `Card`, `Table`, `Tabs`, `Switch`, `Checkbox`, `PageHeader`, etc.) live in `Frontend/src/components/ui/`.
- **Do not write raw interactive HTML elements** (`<button>`, `<input>`, `<select>`, `<textarea>`, `<a>`, `<table>`, browser `confirm()`/`alert()`) directly inside `Frontend/src/features/**` or `Frontend/src/components/shared/**`. Always compose from `@/components/ui`.
- **SVG Icons Only:** Use clean vector icons from `lucide-react` (`AgentIcon`, etc.) rather than Unicode emojis in UI controls.

## Verification Before Opening a Pull Request

Run all backend and frontend checks after your final edit:

```bash
# Backend lint + tests
cd Backend
.venv/bin/ruff check app tests
.venv/bin/pytest -v

# Frontend typecheck + production build
cd Frontend
npm run typecheck
npm run build
```

## Commit Style & Pull Requests
- Write clear, descriptive **past-tense commit messages** summarizing the change (for example, `Implemented ...`, `Updated ...`, `Fixed ...`).
- Keep pull requests focused on a single feature or fix.
- Update documentation (`README.md`, `Docs/V1_PLAN.md`, or `CHANGELOG.md`) when adding new environment variables, migrations, endpoints, or tools.

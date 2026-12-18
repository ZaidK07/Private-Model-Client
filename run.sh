#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/Backend"
FRONTEND_DIR="$ROOT_DIR/Frontend"

BACKEND_PORT="${BACKEND_PORT:-4904}"
FRONTEND_PORT="${FRONTEND_PORT:-4905}"

if [[ ! -f "$BACKEND_DIR/.env" ]]; then
  echo "[PMC] Creating Backend/.env from Backend/.env.example..."
  cp "$BACKEND_DIR/.env.example" "$BACKEND_DIR/.env"
fi

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "[PMC] Ensuring PostgreSQL (pgvector) & RustFS S3 containers are running..."
  docker compose -f "$ROOT_DIR/docker-compose.yml" up -d
fi

if [[ ! -d "$BACKEND_DIR/.venv" ]]; then
  echo "[PMC] Creating Python 3.11 virtual environment..."
  python3.11 -m venv "$BACKEND_DIR/.venv"
  "$BACKEND_DIR/.venv/bin/pip" install --upgrade pip
  "$BACKEND_DIR/.venv/bin/pip" install -e "$BACKEND_DIR[dev]"
fi

if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
  echo "[PMC] Installing Frontend dependencies..."
  (cd "$FRONTEND_DIR" && npm install)
fi

if ! "$BACKEND_DIR/.venv/bin/python" -c "from playwright.sync_api import sync_playwright; p=sync_playwright().start(); b=p.chromium.launch(headless=True); b.close(); p.stop()" >/dev/null 2>&1; then
  echo "[PMC] Installing Playwright Chromium browser..."
  "$BACKEND_DIR/.venv/bin/playwright" install chromium
fi

echo "[PMC] Running Alembic migrations (if database is reachable)..."
(cd "$BACKEND_DIR" && .venv/bin/alembic upgrade head) || echo "[PMC] Warning: database unreachable; skipping migrations."

cleanup() {
  echo ""
  echo "[PMC] Shutting down..."
  [[ -n "${BACK_PID:-}" ]] && kill "$BACK_PID" 2>/dev/null || true
  [[ -n "${FRONT_PID:-}" ]] && kill "$FRONT_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "[PMC] Starting FastAPI Backend on http://127.0.0.1:$BACKEND_PORT (auto-reload enabled)"
(cd "$BACKEND_DIR" && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$BACKEND_PORT" --reload --reload-dir app) &
BACK_PID=$!

echo "[PMC] Starting Vite Frontend on http://127.0.0.1:$FRONTEND_PORT"
(cd "$FRONTEND_DIR" && npm run dev -- --port "$FRONTEND_PORT") &
FRONT_PID=$!

wait

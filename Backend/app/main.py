from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Receive, Scope, Send

from app.common.exceptions import register_exception_handlers
from app.common.s3 import s3_storage
from app.common.tenant import current_account_id
from app.config import get_settings
from app.modules.accounts.router import router as accounts_router
from app.modules.agents.router import router as agents_router
from app.modules.auth.router import router as auth_router
from app.modules.chats.router import router as chats_router
from app.modules.dashboard.router import router as dashboard_router
from app.modules.deep_research.pipeline import recover_stuck_jobs
from app.modules.deep_research.router import router as deep_research_router
from app.modules.files.router import router as files_router
from app.modules.knowledge.router import router as knowledge_router
from app.modules.mcp.router import router as mcp_router
from app.modules.memory.router import router as memory_router
from app.modules.providers.router import router as providers_router
from app.modules.usage.router import router as usage_router


class TenantContextMiddleware:
    """Pure ASGI middleware guaranteeing clean tenant ContextVar isolation per request."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        token = current_account_id.set(None)
        try:
            await self.app(scope, receive, send)
        finally:
            current_account_id.reset(token)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    settings.validate_production_secrets()
    if settings.app_env != "test":
        try:
            await s3_storage.ensure_bucket_exists()
        except Exception:
            pass
        try:
            await recover_stuck_jobs()
        except Exception:
            pass
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(TenantContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)

    @app.get(f"{settings.api_v1_prefix}/health", tags=["system"])
    async def health() -> dict[str, str]:
        return {"status": "ok", "service": "pmc-backend"}

    app.include_router(auth_router, prefix=settings.api_v1_prefix)
    app.include_router(accounts_router, prefix=settings.api_v1_prefix)
    app.include_router(providers_router, prefix=settings.api_v1_prefix)
    app.include_router(files_router, prefix=settings.api_v1_prefix)
    app.include_router(usage_router, prefix=settings.api_v1_prefix)
    app.include_router(dashboard_router, prefix=settings.api_v1_prefix)
    app.include_router(chats_router, prefix=settings.api_v1_prefix)
    app.include_router(deep_research_router, prefix=settings.api_v1_prefix)
    app.include_router(agents_router, prefix=settings.api_v1_prefix)
    app.include_router(memory_router, prefix=settings.api_v1_prefix)
    app.include_router(knowledge_router, prefix=settings.api_v1_prefix)
    app.include_router(mcp_router, prefix=settings.api_v1_prefix)

    return app


app = create_app()

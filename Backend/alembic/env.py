import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from app.common.db import Base
from app.config import get_settings

# Import all ORM models so Alembic metadata includes every table.
from app.modules.accounts.models import Account, RefreshSession  # noqa: F401
from app.modules.agents.models import Agent  # noqa: F401
from app.modules.chats.models import Chat, Message, ToolApproval  # noqa: F401
from app.modules.deep_research.models import (  # noqa: F401
    DeepResearchSettings,
    ResearchJob,
    ResearchLog,
    ResearchSource,
)
from app.modules.files.models import StoredFile  # noqa: F401
from app.modules.knowledge.models import KnowledgeChunk, KnowledgeDocument  # noqa: F401
from app.modules.mcp.models import McpServerConfig  # noqa: F401
from app.modules.memory.models import AccountMemory  # noqa: F401
from app.modules.providers.models import AccountToolSettings, ProviderConfig  # noqa: F401
from app.modules.usage.models import ModelPricing, UsageEvent  # noqa: F401

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def get_url() -> str:
    return get_settings().database_url


def run_migrations_offline() -> None:
    context.configure(
        url=get_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = get_url()
    connectable = async_engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.providers.models import AccountToolSettings


@dataclass
class ToolRuntimeContext:
    """Shared execution context passed into pure PMC tool functions."""

    account_id: UUID
    db: AsyncSession
    tool_settings: AccountToolSettings | None = None
    chat_id: UUID | None = None
    agent_id: UUID | None = None
    emitted_artifacts: list[dict[str, Any]] = field(default_factory=list)

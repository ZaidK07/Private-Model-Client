from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

McpTransport = Literal["streamable_http", "sse"]


class McpServerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    transport: McpTransport = "streamable_http"
    url: str = Field(min_length=8, max_length=512)
    headers: dict[str, str] | None = None
    is_enabled: bool = True
    require_approval: bool = True


class McpServerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    transport: McpTransport | None = None
    url: str | None = Field(default=None, min_length=8, max_length=512)
    headers: dict[str, str] | None = None
    clear_headers: bool = False
    is_enabled: bool | None = None
    require_approval: bool | None = None


class McpServerRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    transport: str
    url: str
    has_headers: bool
    is_enabled: bool
    require_approval: bool
    tools: list[dict[str, Any]]
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_orm_row(cls, row: object) -> "McpServerRead":
        return cls(
            id=row.id,  # type: ignore[attr-defined]
            name=row.name,  # type: ignore[attr-defined]
            transport=row.transport,  # type: ignore[attr-defined]
            url=row.url,  # type: ignore[attr-defined]
            has_headers=row.has_headers,  # type: ignore[attr-defined]
            is_enabled=row.is_enabled,  # type: ignore[attr-defined]
            require_approval=row.require_approval,  # type: ignore[attr-defined]
            tools=list(row.cached_tools_json or []),  # type: ignore[attr-defined]
            created_at=row.created_at,  # type: ignore[attr-defined]
            updated_at=row.updated_at,  # type: ignore[attr-defined]
        )

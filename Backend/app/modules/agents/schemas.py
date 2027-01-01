from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AgentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=400)
    avatar_emoji: str = Field(default="🤖", max_length=16)
    system_prompt: str = Field(default="", max_length=24000)
    default_provider_id: UUID | None = None
    default_model_id: str | None = Field(default=None, max_length=160)
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    max_tokens: int | None = Field(default=None, ge=1, le=200000)
    enabled_tools: list[str] | None = None
    enabled_mcp_ids: list[UUID] = Field(default_factory=list)
    memory_enabled: bool = True
    is_default: bool = False


class AgentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=400)
    avatar_emoji: str | None = Field(default=None, max_length=16)
    system_prompt: str | None = Field(default=None, max_length=24000)
    default_provider_id: UUID | None = None
    default_model_id: str | None = Field(default=None, max_length=160)
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    max_tokens: int | None = Field(default=None, ge=1, le=200000)
    enabled_tools: list[str] | None = None
    enabled_mcp_ids: list[UUID] | None = None
    memory_enabled: bool | None = None
    is_default: bool | None = None


class AgentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    description: str | None
    avatar_emoji: str
    system_prompt: str
    default_provider_id: UUID | None
    default_model_id: str | None
    temperature: float | None
    max_tokens: int | None
    enabled_tools: list[str] | None
    enabled_mcp_ids: list[UUID]
    memory_enabled: bool
    is_default: bool
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_orm_row(cls, row: object) -> "AgentRead":
        return cls(
            id=row.id,  # type: ignore[attr-defined]
            name=row.name,  # type: ignore[attr-defined]
            description=row.description,  # type: ignore[attr-defined]
            avatar_emoji=row.avatar_emoji,  # type: ignore[attr-defined]
            system_prompt=row.system_prompt,  # type: ignore[attr-defined]
            default_provider_id=row.default_provider_id,  # type: ignore[attr-defined]
            default_model_id=row.default_model_id,  # type: ignore[attr-defined]
            temperature=row.temperature,  # type: ignore[attr-defined]
            max_tokens=row.max_tokens,  # type: ignore[attr-defined]
            enabled_tools=row.enabled_tools_json,  # type: ignore[attr-defined]
            enabled_mcp_ids=[UUID(x) for x in (row.enabled_mcp_ids_json or [])],  # type: ignore[attr-defined]
            memory_enabled=row.memory_enabled,  # type: ignore[attr-defined]
            is_default=row.is_default,  # type: ignore[attr-defined]
            created_at=row.created_at,  # type: ignore[attr-defined]
            updated_at=row.updated_at,  # type: ignore[attr-defined]
        )

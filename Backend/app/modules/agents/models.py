from uuid import UUID

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.common.db import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.common.tenant import TenantMixin


class Agent(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """User-defined AI persona with custom prompt, model config, tools, and knowledge."""

    __tablename__ = "agents"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(400), nullable=True)
    avatar_emoji: Mapped[str] = mapped_column(String(16), default="🤖", nullable=False)
    system_prompt: Mapped[str] = mapped_column(Text, default="", nullable=False)
    default_provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    default_model_id: Mapped[str | None] = mapped_column(String(160), nullable=True)
    temperature: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    enabled_tools_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    enabled_mcp_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    memory_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

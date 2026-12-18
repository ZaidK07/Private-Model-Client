from uuid import UUID

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.common.db import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.common.tenant import TenantMixin


class Chat(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Conversation thread owned by a single account."""

    __tablename__ = "chats"

    title: Mapped[str] = mapped_column(String(200), default="New Chat", nullable=False)
    agent_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True, index=True)
    provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    model_id: Mapped[str | None] = mapped_column(String(160), nullable=True)
    system_prompt_override: Mapped[str | None] = mapped_column(Text, nullable=True)
    active_leaf_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Message(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Tree-structured message supporting edits, regeneration, and branching."""

    __tablename__ = "messages"

    chat_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("chats.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    parent_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("messages.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(24), nullable=False)
    content: Mapped[str] = mapped_column(Text, default="", nullable=False)
    reasoning_content: Mapped[str | None] = mapped_column(Text, nullable=True)
    attachments_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    tool_calls_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    artifacts_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    provider_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    model_id: Mapped[str | None] = mapped_column(String(160), nullable=True)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class ToolApproval(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Pending or resolved human-in-the-loop approval for a gated tool call."""

    __tablename__ = "tool_approvals"

    chat_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("chats.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    message_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("messages.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    tool_call_id: Mapped[str] = mapped_column(String(120), nullable=False)
    tool_name: Mapped[str] = mapped_column(String(160), nullable=False)
    args_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False, index=True)

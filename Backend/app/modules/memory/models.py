from uuid import UUID

from sqlalchemy import ForeignKey, Integer, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.common.db import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.common.tenant import TenantMixin


class AccountMemory(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Living Markdown memory document with [chat:...] citations per account or agent."""

    __tablename__ = "account_memories"

    agent_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    content_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    last_distilled_chat_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)

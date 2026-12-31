from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import DateTime, Integer, Numeric, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.common.db import Base, TimestampMixin, UUIDPrimaryKeyMixin, utcnow
from app.common.tenant import TenantMixin


class UsageEvent(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Per-call token, latency, and cost ledger entry scoped to an account."""

    __tablename__ = "usage_events"

    chat_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True, index=True)
    agent_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True, index=True)
    provider_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    model_id: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    call_type: Mapped[str] = mapped_column(String(40), default="chat", nullable=False, index=True)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cached_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reasoning_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    estimated_cost_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 6), default=Decimal("0.000000"), nullable=False
    )


class ModelPricing(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Stored per-account USD pricing per 1M input/output tokens for a model."""

    __tablename__ = "model_pricing"
    __table_args__ = (
        UniqueConstraint("account_id", "model_id", name="uq_model_pricing_account_model"),
    )

    model_id: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    provider_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    input_per_1m_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 6), default=Decimal("0.000000"), nullable=False
    )
    output_per_1m_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 6), default=Decimal("0.000000"), nullable=False
    )
    source: Mapped[str] = mapped_column(String(32), default="web_search", nullable=False)
    source_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    source_note: Mapped[str | None] = mapped_column(String(512), nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.common.db import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.common.tenant import TenantMixin


class DeepResearchSettings(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Per-account 2-model configuration and safety caps for Deep Research."""

    __tablename__ = "deep_research_settings"
    __table_args__ = (
        UniqueConstraint("account_id", name="uq_deep_research_settings_account"),
    )

    reader_provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    reader_model_id: Mapped[str | None] = mapped_column(String(160), nullable=True)

    writer_provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    writer_model_id: Mapped[str | None] = mapped_column(String(160), nullable=True)

    max_gap_rounds: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    max_sources_per_round: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    max_total_sources: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    max_item_retries: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    fetch_concurrency: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    max_page_chars: Mapped[int] = mapped_column(Integer, default=18000, nullable=False)


class ResearchJob(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Checkpointed autonomous Deep Research job with snapshotted models and final report."""

    __tablename__ = "research_jobs"
    __table_args__ = (
        Index("ix_research_jobs_account_status", "account_id", "status"),
    )

    title: Mapped[str] = mapped_column(String(255), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="planning", nullable=False, index=True)
    checkpoint_stage: Mapped[str] = mapped_column(String(32), default="planning", nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # Snapshotted model selections (so Settings changes never mutate active jobs)
    reader_provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    reader_provider_type: Mapped[str] = mapped_column(String(40), nullable=False)
    reader_model_id: Mapped[str] = mapped_column(String(160), nullable=False)

    writer_provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    writer_provider_type: Mapped[str] = mapped_column(String(40), nullable=False)
    writer_model_id: Mapped[str] = mapped_column(String(160), nullable=False)

    # Snapshotted caps
    max_gap_rounds: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    max_sources_per_round: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    max_total_sources: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    max_item_retries: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    fetch_concurrency: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    max_page_chars: Mapped[int] = mapped_column(Integer, default=18000, nullable=False)

    blueprint_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    gap_round: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    pending_queries_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    next_source_seq: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    report_markdown: Mapped[str | None] = mapped_column(Text, nullable=True)
    report_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    citation_audit_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

    reader_input_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reader_output_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    writer_input_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    writer_output_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    estimated_cost_usd: Mapped[Decimal] = mapped_column(
        Numeric(12, 6), default=Decimal("0.000000"), nullable=False
    )

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ResearchSource(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Deduplicated web source and Reader-distilled facts pinned to citation_code."""

    __tablename__ = "research_sources"
    __table_args__ = (
        UniqueConstraint("job_id", "url", name="uq_research_sources_job_url"),
    )

    job_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("research_jobs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    citation_code: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    domain: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    query: Mapped[str] = mapped_column(Text, default="", nullable=False)
    snippet: Mapped[str] = mapped_column(Text, default="", nullable=False)
    gap_round: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    content_chars: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    relevance_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    extracted_notes_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, nullable=False
    )


class ResearchLog(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Categorized diagnostic log entry for Deep Research observability."""

    __tablename__ = "research_logs"
    __table_args__ = (
        Index("ix_research_logs_account_job_created", "account_id", "job_id", "created_at"),
        Index("ix_research_logs_account_cat_level", "account_id", "category", "level"),
    )

    job_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("research_jobs.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    level: Mapped[str] = mapped_column(String(16), default="info", nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(32), default="system", nullable=False, index=True)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    model_id: Mapped[str | None] = mapped_column(String(160), nullable=True)
    details_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

"""Add deep_research_settings, research_jobs, research_sources, and research_logs.

Revision ID: 0008_deep_research
Revises: 0007_default_none_enabled_models
Create Date: 2026-12-19
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0008_deep_research"
down_revision: Union[str, Sequence[str], None] = "0007_default_none_enabled_models"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _enable_rls(table_name: str) -> None:
    op.execute(f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY")
    op.execute(
        f"""
        CREATE POLICY {table_name}_tenant_isolation ON {table_name}
        USING (
            current_setting('app.current_account_id', true) IS NOT NULL
            AND current_setting('app.current_account_id', true) <> ''
            AND account_id = current_setting('app.current_account_id', true)::uuid
        )
        """
    )


def upgrade() -> None:
    op.create_table(
        "deep_research_settings",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("reader_provider_id", sa.Uuid(), nullable=True),
        sa.Column("reader_model_id", sa.String(length=160), nullable=True),
        sa.Column("writer_provider_id", sa.Uuid(), nullable=True),
        sa.Column("writer_model_id", sa.String(length=160), nullable=True),
        sa.Column("max_gap_rounds", sa.Integer(), nullable=False, server_default="2"),
        sa.Column("max_sources_per_round", sa.Integer(), nullable=False, server_default="8"),
        sa.Column("max_total_sources", sa.Integer(), nullable=False, server_default="24"),
        sa.Column("max_item_retries", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("fetch_concurrency", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("max_page_chars", sa.Integer(), nullable=False, server_default="18000"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reader_provider_id"], ["provider_configs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["writer_provider_id"], ["provider_configs.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("account_id", name="uq_deep_research_settings_account"),
    )
    op.create_index(
        "ix_deep_research_settings_account_id", "deep_research_settings", ["account_id"]
    )
    _enable_rls("deep_research_settings")

    op.create_table(
        "research_jobs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="planning"),
        sa.Column("checkpoint_stage", sa.String(length=32), nullable=False, server_default="planning"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("cancel_requested", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("reader_provider_id", sa.Uuid(), nullable=True),
        sa.Column("reader_provider_type", sa.String(length=40), nullable=False),
        sa.Column("reader_model_id", sa.String(length=160), nullable=False),
        sa.Column("writer_provider_id", sa.Uuid(), nullable=True),
        sa.Column("writer_provider_type", sa.String(length=40), nullable=False),
        sa.Column("writer_model_id", sa.String(length=160), nullable=False),
        sa.Column("max_gap_rounds", sa.Integer(), nullable=False, server_default="2"),
        sa.Column("max_sources_per_round", sa.Integer(), nullable=False, server_default="8"),
        sa.Column("max_total_sources", sa.Integer(), nullable=False, server_default="24"),
        sa.Column("max_item_retries", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("fetch_concurrency", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("max_page_chars", sa.Integer(), nullable=False, server_default="18000"),
        sa.Column("blueprint_json", sa.JSON(), nullable=True),
        sa.Column("gap_round", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("pending_queries_json", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("next_source_seq", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("report_markdown", sa.Text(), nullable=True),
        sa.Column("report_summary", sa.Text(), nullable=True),
        sa.Column("citation_audit_json", sa.JSON(), nullable=True),
        sa.Column("reader_input_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("reader_output_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("writer_input_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("writer_output_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("estimated_cost_usd", sa.Numeric(precision=12, scale=6), nullable=False, server_default="0.000000"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reader_provider_id"], ["provider_configs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["writer_provider_id"], ["provider_configs.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_research_jobs_account_id", "research_jobs", ["account_id"])
    op.create_index("ix_research_jobs_status", "research_jobs", ["status"])
    op.create_index("ix_research_jobs_account_status", "research_jobs", ["account_id", "status"])
    _enable_rls("research_jobs")

    op.create_table(
        "research_sources",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("citation_code", sa.String(length=16), nullable=False),
        sa.Column("url", sa.Text(), nullable=False),
        sa.Column("title", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("domain", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("query", sa.Text(), nullable=False, server_default=""),
        sa.Column("snippet", sa.Text(), nullable=False, server_default=""),
        sa.Column("gap_round", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("content_chars", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("relevance_score", sa.Float(), nullable=False, server_default="0"),
        sa.Column("extracted_notes_json", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["job_id"], ["research_jobs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("job_id", "url", name="uq_research_sources_job_url"),
    )
    op.create_index("ix_research_sources_account_id", "research_sources", ["account_id"])
    op.create_index("ix_research_sources_job_id", "research_sources", ["job_id"])
    op.create_index("ix_research_sources_citation_code", "research_sources", ["citation_code"])
    op.create_index("ix_research_sources_status", "research_sources", ["status"])
    _enable_rls("research_sources")

    op.create_table(
        "research_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=True),
        sa.Column("level", sa.String(length=16), nullable=False, server_default="info"),
        sa.Column("category", sa.String(length=32), nullable=False, server_default="system"),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("model_id", sa.String(length=160), nullable=True),
        sa.Column("details_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["job_id"], ["research_jobs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_research_logs_account_id", "research_logs", ["account_id"])
    op.create_index("ix_research_logs_job_id", "research_logs", ["job_id"])
    op.create_index("ix_research_logs_level", "research_logs", ["level"])
    op.create_index("ix_research_logs_category", "research_logs", ["category"])
    op.create_index(
        "ix_research_logs_account_job_created",
        "research_logs",
        ["account_id", "job_id", "created_at"],
    )
    op.create_index(
        "ix_research_logs_account_cat_level",
        "research_logs",
        ["account_id", "category", "level"],
    )
    _enable_rls("research_logs")


def downgrade() -> None:
    op.drop_table("research_logs")
    op.drop_table("research_sources")
    op.drop_table("research_jobs")
    op.drop_table("deep_research_settings")

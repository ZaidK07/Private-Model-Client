"""Add provider_configs, account_tool_settings, stored_files, and usage_events.

Revision ID: 0002_providers_files_usage
Revises: 0001_initial_accounts_auth
Create Date: 2026-12-18
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002_providers_files_usage"
down_revision: Union[str, Sequence[str], None] = "0001_initial_accounts_auth"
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
        "provider_configs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("provider_type", sa.String(length=40), nullable=False),
        sa.Column("label", sa.String(length=120), nullable=False),
        sa.Column("encrypted_api_key", sa.Text(), nullable=True),
        sa.Column("key_preview", sa.String(length=32), nullable=True),
        sa.Column("base_url", sa.String(length=512), nullable=True),
        sa.Column("models_json", sa.JSON(), nullable=False),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_provider_configs_account_id", "provider_configs", ["account_id"])
    op.create_index("ix_provider_configs_provider_type", "provider_configs", ["provider_type"])
    _enable_rls("provider_configs")

    op.create_table(
        "account_tool_settings",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("search_provider", sa.String(length=40), nullable=False),
        sa.Column("encrypted_search_api_key", sa.Text(), nullable=True),
        sa.Column("search_key_preview", sa.String(length=32), nullable=True),
        sa.Column("searxng_url", sa.String(length=512), nullable=True),
        sa.Column("pro_extractor_provider", sa.String(length=40), nullable=True),
        sa.Column("encrypted_extractor_api_key", sa.Text(), nullable=True),
        sa.Column("extractor_key_preview", sa.String(length=32), nullable=True),
        sa.Column("embedding_provider_id", sa.Uuid(), nullable=True),
        sa.Column("embedding_model", sa.String(length=160), nullable=True),
        sa.Column("image_provider_id", sa.Uuid(), nullable=True),
        sa.Column("image_model", sa.String(length=160), nullable=True),
        sa.Column("title_provider_id", sa.Uuid(), nullable=True),
        sa.Column("title_model", sa.String(length=160), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["embedding_provider_id"], ["provider_configs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["image_provider_id"], ["provider_configs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["title_provider_id"], ["provider_configs.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_account_tool_settings_account_id", "account_tool_settings", ["account_id"])
    _enable_rls("account_tool_settings")

    op.create_table(
        "stored_files",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("content_type", sa.String(length=160), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("s3_key", sa.String(length=512), nullable=False),
        sa.Column("category", sa.String(length=40), nullable=False),
        sa.Column("checksum_sha256", sa.String(length=64), nullable=False),
        sa.Column("extracted_text", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_stored_files_account_id", "stored_files", ["account_id"])
    op.create_index("ix_stored_files_category", "stored_files", ["category"])
    op.create_index("ix_stored_files_s3_key", "stored_files", ["s3_key"], unique=True)
    _enable_rls("stored_files")

    op.create_table(
        "usage_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("chat_id", sa.Uuid(), nullable=True),
        sa.Column("agent_id", sa.Uuid(), nullable=True),
        sa.Column("provider_type", sa.String(length=40), nullable=False),
        sa.Column("model_id", sa.String(length=160), nullable=False),
        sa.Column("call_type", sa.String(length=40), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=False),
        sa.Column("output_tokens", sa.Integer(), nullable=False),
        sa.Column("cached_tokens", sa.Integer(), nullable=False),
        sa.Column("reasoning_tokens", sa.Integer(), nullable=False),
        sa.Column("latency_ms", sa.Integer(), nullable=False),
        sa.Column("estimated_cost_usd", sa.Numeric(precision=12, scale=6), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_usage_events_account_id", "usage_events", ["account_id"])
    op.create_index("ix_usage_events_chat_id", "usage_events", ["chat_id"])
    op.create_index("ix_usage_events_agent_id", "usage_events", ["agent_id"])
    op.create_index("ix_usage_events_provider_type", "usage_events", ["provider_type"])
    op.create_index("ix_usage_events_model_id", "usage_events", ["model_id"])
    op.create_index("ix_usage_events_call_type", "usage_events", ["call_type"])
    _enable_rls("usage_events")


def downgrade() -> None:
    for tbl in ("usage_events", "stored_files", "account_tool_settings", "provider_configs"):
        op.execute(f"DROP POLICY IF EXISTS {tbl}_tenant_isolation ON {tbl}")
        op.drop_table(tbl)

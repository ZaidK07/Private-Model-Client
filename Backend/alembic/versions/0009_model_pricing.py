"""Add model_pricing table with tenant RLS isolation.

Revision ID: 0009_model_pricing
Revises: 0008_deep_research
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0009_model_pricing"
down_revision: str | Sequence[str] | None = "0008_deep_research"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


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
        "model_pricing",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("model_id", sa.String(length=160), nullable=False),
        sa.Column("provider_type", sa.String(length=40), nullable=True),
        sa.Column(
            "input_per_1m_usd",
            sa.Numeric(precision=12, scale=6),
            nullable=False,
            server_default="0.000000",
        ),
        sa.Column(
            "output_per_1m_usd",
            sa.Numeric(precision=12, scale=6),
            nullable=False,
            server_default="0.000000",
        ),
        sa.Column("source", sa.String(length=32), nullable=False, server_default="web_search"),
        sa.Column("source_url", sa.String(length=512), nullable=True),
        sa.Column("source_note", sa.String(length=512), nullable=True),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("account_id", "model_id", name="uq_model_pricing_account_model"),
    )
    op.create_index("ix_model_pricing_account_id", "model_pricing", ["account_id"])
    op.create_index("ix_model_pricing_model_id", "model_pricing", ["model_id"])
    _enable_rls("model_pricing")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS model_pricing_tenant_isolation ON model_pricing")
    op.drop_index("ix_model_pricing_model_id", table_name="model_pricing")
    op.drop_index("ix_model_pricing_account_id", table_name="model_pricing")
    op.drop_table("model_pricing")

"""Add model_display_names_json to provider_configs.

Revision ID: 0010_provider_model_display_names
Revises: 0009_model_pricing
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0010_model_display_names"
down_revision: str | Sequence[str] | None = "0009_model_pricing"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "provider_configs",
        sa.Column(
            "model_display_names_json",
            sa.JSON(),
            nullable=False,
            server_default="{}",
        ),
    )


def downgrade() -> None:
    op.drop_column("provider_configs", "model_display_names_json")

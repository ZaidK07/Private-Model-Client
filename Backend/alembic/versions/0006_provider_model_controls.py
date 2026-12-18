"""Add custom_models_json, enabled_models_json, and default_model to provider_configs.

Revision ID: 0006_provider_model_controls
Revises: 0005_agents_memory_knowledge_mcp
Create Date: 2026-12-18
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0006_provider_model_controls"
down_revision: Union[str, Sequence[str], None] = "0005_agents_memory_knowledge_mcp"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "provider_configs",
        sa.Column("custom_models_json", sa.JSON(), nullable=False, server_default="[]"),
    )
    op.add_column(
        "provider_configs",
        sa.Column("enabled_models_json", sa.JSON(), nullable=True),
    )
    op.add_column(
        "provider_configs",
        sa.Column("default_model", sa.String(length=160), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("provider_configs", "default_model")
    op.drop_column("provider_configs", "enabled_models_json")
    op.drop_column("provider_configs", "custom_models_json")

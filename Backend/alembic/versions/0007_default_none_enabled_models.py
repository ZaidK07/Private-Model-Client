"""Default enabled_models_json to empty list (none selected by default).

Revision ID: 0007_default_none_enabled_models
Revises: 0006_provider_model_controls
Create Date: 2026-12-18
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0007_default_none_enabled_models"
down_revision: Union[str, Sequence[str], None] = "0006_provider_model_controls"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "UPDATE provider_configs SET enabled_models_json = '[]' "
        "WHERE enabled_models_json IS NULL"
    )
    op.alter_column(
        "provider_configs",
        "enabled_models_json",
        existing_type=sa.JSON(),
        nullable=False,
        server_default="[]",
    )


def downgrade() -> None:
    op.alter_column(
        "provider_configs",
        "enabled_models_json",
        existing_type=sa.JSON(),
        nullable=True,
        server_default=None,
    )

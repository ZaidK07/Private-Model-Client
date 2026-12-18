"""Add tool_approvals table with PostgreSQL RLS.

Revision ID: 0004_tool_approvals
Revises: 0003_chats_messages
Create Date: 2026-12-18
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004_tool_approvals"
down_revision: Union[str, Sequence[str], None] = "0003_chats_messages"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "tool_approvals",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("chat_id", sa.Uuid(), nullable=False),
        sa.Column("message_id", sa.Uuid(), nullable=False),
        sa.Column("tool_call_id", sa.String(length=120), nullable=False),
        sa.Column("tool_name", sa.String(length=160), nullable=False),
        sa.Column("args_json", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["chat_id"], ["chats.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["message_id"], ["messages.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_tool_approvals_account_id", "tool_approvals", ["account_id"])
    op.create_index("ix_tool_approvals_chat_id", "tool_approvals", ["chat_id"])
    op.create_index("ix_tool_approvals_message_id", "tool_approvals", ["message_id"])
    op.create_index("ix_tool_approvals_status", "tool_approvals", ["status"])

    op.execute("ALTER TABLE tool_approvals ENABLE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY tool_approvals_tenant_isolation ON tool_approvals
        USING (
            current_setting('app.current_account_id', true) IS NOT NULL
            AND current_setting('app.current_account_id', true) <> ''
            AND account_id = current_setting('app.current_account_id', true)::uuid
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS tool_approvals_tenant_isolation ON tool_approvals")
    op.drop_table("tool_approvals")

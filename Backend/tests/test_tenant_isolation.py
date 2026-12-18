from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import utcnow
from app.common.exceptions import TenantContextMissingError, TenantViolationError
from app.common.security import hash_password
from app.common.tenant import bind_tenant_context
from app.modules.accounts.models import Account, RefreshSession


async def _create_account(db: AsyncSession, email: str) -> Account:
    account = Account(
        email=email,
        display_name=email.split("@")[0],
        password_hash=hash_password("StrongPass123!"),
    )
    db.add(account)
    await db.flush()
    return account


async def test_orm_queries_fail_closed_without_tenant_context(db_session: AsyncSession) -> None:
    with pytest.raises(TenantContextMissingError):
        await db_session.execute(select(RefreshSession))


async def test_orm_select_update_delete_automatically_scoped_by_account(
    db_session: AsyncSession,
) -> None:
    acc_a = await _create_account(db_session, "alice@example.com")
    acc_b = await _create_account(db_session, "bob@example.com")

    with bind_tenant_context(acc_a.id):
        sess_a = RefreshSession(
            token_hash="hash_a_" + uuid4().hex,
            family_id=uuid4(),
            expires_at=utcnow() + timedelta(days=7),
        )
        db_session.add(sess_a)
        await db_session.flush()
        # account_id auto-populated by before_flush
        assert sess_a.account_id == acc_a.id

    with bind_tenant_context(acc_b.id):
        sess_b = RefreshSession(
            token_hash="hash_b_" + uuid4().hex,
            family_id=uuid4(),
            expires_at=utcnow() + timedelta(days=7),
        )
        db_session.add(sess_b)
        await db_session.flush()

        # Bob queries RefreshSession with NO .where(account_id==...) and sees ONLY Bob's row.
        rows = (await db_session.execute(select(RefreshSession))).scalars().all()
        assert len(rows) == 1
        assert rows[0].id == sess_b.id

        # Bob attempts bulk update across all rows; Alice's row remains untouched.
        await db_session.execute(update(RefreshSession).values(user_agent="bob-agent"))
        await db_session.flush()

        # Bob attempts bulk delete across all rows; only Bob's row is deleted.
        await db_session.execute(delete(RefreshSession))
        await db_session.flush()

    with bind_tenant_context(acc_a.id):
        alice_rows = (await db_session.execute(select(RefreshSession))).scalars().all()
        assert len(alice_rows) == 1
        assert alice_rows[0].id == sess_a.id
        assert alice_rows[0].user_agent is None


async def test_cross_tenant_insert_or_mutation_blocked(db_session: AsyncSession) -> None:
    acc_a = await _create_account(db_session, "carol@example.com")
    acc_b = await _create_account(db_session, "dave@example.com")

    with bind_tenant_context(acc_a.id):
        spoofed = RefreshSession(
            account_id=acc_b.id,
            token_hash="hash_spoof_" + uuid4().hex,
            family_id=uuid4(),
            expires_at=utcnow() + timedelta(days=7),
        )
        db_session.add(spoofed)
        with pytest.raises(TenantViolationError):
            await db_session.flush()
        await db_session.rollback()

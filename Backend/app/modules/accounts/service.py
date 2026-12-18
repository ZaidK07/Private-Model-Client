from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import utcnow
from app.common.exceptions import NotFoundError, UnauthorizedError
from app.common.security import hash_password, verify_password
from app.modules.accounts.models import Account, RefreshSession
from app.modules.accounts.schemas import AccountUpdate, PasswordChangeRequest


async def get_account_profile(db: AsyncSession, account_id: UUID) -> Account:
    result = await db.execute(
        select(Account)
        .where(Account.id == account_id)
        .execution_options(include_all_tenants=True)
    )
    account = result.scalar_one_or_none()
    if account is None:
        raise NotFoundError("Account not found.")
    return account


async def update_account_profile(
    db: AsyncSession, account: Account, payload: AccountUpdate
) -> Account:
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(account, field, value)
    await db.flush()
    await db.refresh(account)
    return account


async def change_account_password(
    db: AsyncSession, account: Account, payload: PasswordChangeRequest
) -> None:
    if not verify_password(payload.current_password, account.password_hash):
        raise UnauthorizedError("Current password is incorrect.")
    account.password_hash = hash_password(payload.new_password)
    await db.flush()


async def list_active_sessions(db: AsyncSession) -> list[RefreshSession]:
    """List refresh sessions automatically scoped to current tenant account_id."""
    result = await db.execute(
        select(RefreshSession)
        .where(RefreshSession.revoked_at.is_(None))
        .order_by(RefreshSession.created_at.desc())
    )
    return list(result.scalars().all())


async def revoke_session_by_id(db: AsyncSession, session_id: UUID) -> None:
    """Revoke a session automatically scoped to current tenant account_id."""
    result = await db.execute(select(RefreshSession).where(RefreshSession.id == session_id))
    session = result.scalar_one_or_none()
    if session is None:
        raise NotFoundError("Session not found.")
    session.revoked_at = utcnow()
    await db.flush()

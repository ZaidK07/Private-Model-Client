from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import utcnow
from app.common.exceptions import ConflictError, ForbiddenError, UnauthorizedError
from app.common.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.common.tenant import bind_tenant_context, set_postgres_rls_context
from app.config import get_settings
from app.modules.accounts.models import Account, RefreshSession
from app.modules.auth.schemas import AuthTokenResponse, LoginRequest, RegisterRequest


def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt


async def _issue_session_tokens(
    db: AsyncSession,
    *,
    account: Account,
    family_id: UUID | None = None,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> tuple[AuthTokenResponse, RefreshSession]:
    settings = get_settings()
    raw_refresh = generate_refresh_token()
    session_row = RefreshSession(
        account_id=account.id,
        token_hash=hash_refresh_token(raw_refresh),
        family_id=family_id or uuid4(),
        expires_at=utcnow() + timedelta(days=settings.refresh_token_expire_days),
        user_agent=user_agent[:512] if user_agent else None,
        ip_address=ip_address[:64] if ip_address else None,
    )
    with bind_tenant_context(account.id):
        await set_postgres_rls_context(db, account.id)
        db.add(session_row)
        await db.flush()

    access_token, expires_in = create_access_token(account.id)
    response = AuthTokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=expires_in,
        account=account,  # type: ignore[arg-type]
    )
    return response, session_row


async def register_account(
    db: AsyncSession,
    payload: RegisterRequest,
    *,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> AuthTokenResponse:
    settings = get_settings()
    if not settings.allow_self_registration:
        # Still allow bootstrapping the very first admin account if database is empty.
        count_res = await db.execute(
            select(func.count(Account.id)).execution_options(include_all_tenants=True)
        )
        if (count_res.scalar() or 0) > 0:
            raise ForbiddenError("Self-registration is disabled. Please contact admin for account.")

    normalized_email = payload.email.strip().lower()
    existing = await db.execute(
        select(Account)
        .where(Account.email == normalized_email)
        .execution_options(include_all_tenants=True)
    )
    if existing.scalar_one_or_none() is not None:
        raise ConflictError("An account with this email already exists.")

    total_accounts_res = await db.execute(
        select(func.count(Account.id)).execution_options(include_all_tenants=True)
    )
    is_first_account = (total_accounts_res.scalar() or 0) == 0

    account = Account(
        email=normalized_email,
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
        is_admin=is_first_account,
    )
    db.add(account)
    await db.flush()
    await db.refresh(account)

    token_resp, _ = await _issue_session_tokens(
        db, account=account, user_agent=user_agent, ip_address=ip_address
    )
    return token_resp


async def login_account(
    db: AsyncSession,
    payload: LoginRequest,
    *,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> AuthTokenResponse:
    normalized_email = payload.email.strip().lower()
    res = await db.execute(
        select(Account)
        .where(Account.email == normalized_email)
        .execution_options(include_all_tenants=True)
    )
    account = res.scalar_one_or_none()
    if account is None or not verify_password(payload.password, account.password_hash):
        raise UnauthorizedError("Invalid email or password.")
    if not account.is_active:
        raise ForbiddenError("This account has been deactivated.")

    token_resp, _ = await _issue_session_tokens(
        db, account=account, user_agent=user_agent, ip_address=ip_address
    )
    return token_resp


async def refresh_auth_tokens(
    db: AsyncSession,
    raw_refresh_token: str,
    *,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> AuthTokenResponse:
    token_hash = hash_refresh_token(raw_refresh_token)
    res = await db.execute(
        select(RefreshSession)
        .where(RefreshSession.token_hash == token_hash)
        .execution_options(include_all_tenants=True)
    )
    existing_session = res.scalar_one_or_none()
    if existing_session is None:
        raise UnauthorizedError("Invalid refresh token.")

    if existing_session.revoked_at is not None:
        # Refresh token reuse detected: revoke entire session family.
        await db.execute(
            update(RefreshSession)
            .where(
                RefreshSession.family_id == existing_session.family_id,
                RefreshSession.revoked_at.is_(None),
            )
            .values(revoked_at=utcnow())
            .execution_options(include_all_tenants=True)
        )
        await db.commit()
        raise UnauthorizedError(
            "Refresh token reuse detected. Session family has been revoked.",
            code="refresh_reuse_detected",
        )

    if _ensure_utc(existing_session.expires_at) <= utcnow():
        raise UnauthorizedError("Refresh token has expired.", code="refresh_expired")

    acc_res = await db.execute(
        select(Account)
        .where(Account.id == existing_session.account_id)
        .execution_options(include_all_tenants=True)
    )
    account = acc_res.scalar_one_or_none()
    if account is None or not account.is_active:
        raise UnauthorizedError("Account is inactive or no longer exists.")

    token_resp, new_session = await _issue_session_tokens(
        db,
        account=account,
        family_id=existing_session.family_id,
        user_agent=user_agent,
        ip_address=ip_address,
    )
    with bind_tenant_context(account.id):
        existing_session.revoked_at = utcnow()
        existing_session.replaced_by_id = new_session.id
        await db.flush()

    return token_resp


async def logout_session(db: AsyncSession, raw_refresh_token: str) -> None:
    token_hash = hash_refresh_token(raw_refresh_token)
    res = await db.execute(
        select(RefreshSession)
        .where(RefreshSession.token_hash == token_hash)
        .execution_options(include_all_tenants=True)
    )
    session_row = res.scalar_one_or_none()
    if session_row is not None and session_row.revoked_at is None:
        with bind_tenant_context(session_row.account_id):
            await set_postgres_rls_context(db, session_row.account_id)
            session_row.revoked_at = utcnow()
            await db.flush()

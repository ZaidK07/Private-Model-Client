from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.common.exceptions import ForbiddenError, UnauthorizedError
from app.common.security import decode_access_token
from app.common.tenant import current_account_id, set_postgres_rls_context
from app.modules.accounts.models import Account

_bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_account(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> Account:
    """Authenticate Bearer JWT, verify active account, and bind tenant context."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise UnauthorizedError("Authentication credentials were not provided.")

    account_id = decode_access_token(credentials.credentials)

    res = await db.execute(
        select(Account)
        .where(Account.id == account_id)
        .execution_options(include_all_tenants=True)
    )
    account = res.scalar_one_or_none()
    if account is None:
        raise UnauthorizedError("Account does not exist.")
    if not account.is_active:
        raise ForbiddenError("Account is deactivated.")

    # Bound for the entire request lifecycle; reset by TenantMiddleware on ASGI exit.
    current_account_id.set(account.id)
    await set_postgres_rls_context(db, account.id)
    return account


async def get_current_admin(
    current_account: Account = Depends(get_current_account),
) -> Account:
    if not current_account.is_admin:
        raise ForbiddenError("Administrator privileges required.")
    return current_account

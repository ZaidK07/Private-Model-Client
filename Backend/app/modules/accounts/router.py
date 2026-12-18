from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts import service
from app.modules.accounts.models import Account
from app.modules.accounts.schemas import (
    AccountRead,
    AccountUpdate,
    PasswordChangeRequest,
    RefreshSessionRead,
)
from app.modules.auth.dependencies import get_current_account

router = APIRouter(prefix="/accounts", tags=["accounts"])


@router.get("/me", response_model=AccountRead)
async def get_me(current_account: Account = Depends(get_current_account)) -> Account:
    return current_account


@router.patch("/me", response_model=AccountRead)
async def patch_me(
    payload: AccountUpdate,
    current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> Account:
    return await service.update_account_profile(db, current_account, payload)


@router.post("/me/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    payload: PasswordChangeRequest,
    current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.change_account_password(db, current_account, payload)


@router.get("/me/sessions", response_model=list[RefreshSessionRead])
async def list_sessions(
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list:
    return await service.list_active_sessions(db)


@router.delete("/me/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_session(
    session_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.revoke_session_by_id(db, session_id)

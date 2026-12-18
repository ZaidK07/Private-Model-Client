from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.usage import service
from app.modules.usage.schemas import UsageEventRead, UsageSummaryResponse

router = APIRouter(prefix="/usage", tags=["usage"])


@router.get("/summary", response_model=UsageSummaryResponse)
async def usage_summary(
    days: int = Query(default=30, ge=1, le=365),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> UsageSummaryResponse:
    return await service.get_usage_summary(db, days=days)


@router.get("/events", response_model=list[UsageEventRead])
async def usage_events(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list:
    return await service.list_usage_events(db, limit=limit, offset=offset)

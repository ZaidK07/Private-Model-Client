from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.dashboard import service
from app.modules.dashboard.schemas import DashboardOverviewResponse

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("", response_model=DashboardOverviewResponse)
async def get_dashboard_overview(
    days: int = Query(default=30, ge=1, le=365),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> DashboardOverviewResponse:
    return await service.get_dashboard_overview(db, days=days)

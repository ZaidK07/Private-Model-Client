from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.usage import service
from app.modules.usage.schemas import (
    FetchAllModelPricingRequest,
    FetchAllModelPricingResponse,
    FetchModelPricingRequest,
    FetchModelPricingResult,
    ModelPricingDeleteResponse,
    ModelPricingMutateResponse,
    ModelPricingRead,
    ModelPricingUpsert,
    UsageEventRead,
    UsageSummaryResponse,
)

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


@router.get("/pricing", response_model=list[ModelPricingRead])
async def get_model_pricing(
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[ModelPricingRead]:
    rows = await service.list_model_pricing(db)
    return [ModelPricingRead.model_validate(r) for r in rows]


@router.put("/pricing", response_model=ModelPricingMutateResponse)
async def put_model_pricing(
    payload: ModelPricingUpsert,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ModelPricingMutateResponse:
    row, updated_events, updated_jobs = await service.upsert_model_pricing(
        db,
        model_id=payload.model_id,
        provider_type=payload.provider_type,
        input_per_1m_usd=payload.input_per_1m_usd,
        output_per_1m_usd=payload.output_per_1m_usd,
        source="manual",
        source_url=None,
        source_note=payload.source_note or "Manually set",
    )
    return ModelPricingMutateResponse(
        pricing=ModelPricingRead.model_validate(row),
        updated_events=updated_events,
        updated_jobs=updated_jobs,
    )


@router.delete("/pricing", response_model=ModelPricingDeleteResponse)
async def delete_model_pricing(
    model_id: str = Query(..., min_length=1, max_length=160),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ModelPricingDeleteResponse:
    deleted, updated_events, updated_jobs = await service.delete_model_pricing(
        db, model_id=model_id
    )
    return ModelPricingDeleteResponse(
        deleted=deleted,
        model_id=model_id.strip(),
        updated_events=updated_events,
        updated_jobs=updated_jobs,
    )


@router.post("/pricing/fetch", response_model=FetchModelPricingResult)
async def fetch_model_pricing(
    payload: FetchModelPricingRequest,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> FetchModelPricingResult:
    return await service.fetch_and_store_model_pricing(
        db, model_id=payload.model_id, provider_type=payload.provider_type
    )


@router.post("/pricing/fetch-all", response_model=FetchAllModelPricingResponse)
async def fetch_all_pricing(
    payload: FetchAllModelPricingRequest,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> FetchAllModelPricingResponse:
    return await service.fetch_all_model_pricing(
        db, only_missing=payload.only_missing, model_ids=payload.model_ids
    )

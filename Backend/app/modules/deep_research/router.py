import asyncio
from collections.abc import AsyncIterator
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import async_session_factory, get_db
from app.common.sse import format_sse
from app.common.tenant import bind_tenant_context, set_postgres_rls_context
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.deep_research import service
from app.modules.deep_research.models import ResearchJob, ResearchLog
from app.modules.deep_research.schemas import (
    BlueprintReviseRequest,
    DeepResearchSettingsResponse,
    DeepResearchSettingsUpdate,
    ResearchBlueprint,
    ResearchJobCreate,
    ResearchJobDetailResponse,
    ResearchJobSummaryResponse,
    ResearchLogResponse,
    ResearchLogsPageResponse,
    ResearchReportDetailResponse,
    ResearchReportSummaryResponse,
)

router = APIRouter(prefix="/deep-research", tags=["deep-research"])

_TERMINAL_STATUSES = {"awaiting_approval", "completed", "errored", "cancelled"}


@router.get("/settings", response_model=DeepResearchSettingsResponse)
async def get_deep_research_settings(
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> DeepResearchSettingsResponse:
    return await service.get_settings(db)


@router.put("/settings", response_model=DeepResearchSettingsResponse)
async def update_deep_research_settings(
    payload: DeepResearchSettingsUpdate,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> DeepResearchSettingsResponse:
    return await service.update_settings(db, payload)


@router.get("/jobs", response_model=list[ResearchJobSummaryResponse])
async def list_research_jobs(
    status_filter: str | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[ResearchJobSummaryResponse]:
    return await service.list_jobs(db, status=status_filter, q=q, limit=limit)


@router.post("/jobs", response_model=ResearchJobDetailResponse, status_code=status.HTTP_201_CREATED)
async def create_research_job(
    payload: ResearchJobCreate,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchJobDetailResponse:
    return await service.create_job(db, payload)


@router.get("/jobs/{job_id}", response_model=ResearchJobDetailResponse)
async def get_research_job(
    job_id: UUID,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchJobDetailResponse:
    return await service.get_job_detail(db, job_id)


@router.patch("/jobs/{job_id}/blueprint", response_model=ResearchJobDetailResponse)
async def update_research_blueprint(
    job_id: UUID,
    payload: ResearchBlueprint,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchJobDetailResponse:
    return await service.update_blueprint(db, job_id, payload)


@router.post("/jobs/{job_id}/blueprint/revise", response_model=ResearchJobDetailResponse)
async def revise_research_blueprint(
    job_id: UUID,
    payload: BlueprintReviseRequest,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchJobDetailResponse:
    return await service.revise_blueprint(db, job_id, payload.feedback)


@router.post("/jobs/{job_id}/start", response_model=ResearchJobDetailResponse)
async def start_research_job(
    job_id: UUID,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchJobDetailResponse:
    return await service.start_job(db, job_id)


@router.post("/jobs/{job_id}/retry", response_model=ResearchJobDetailResponse)
async def retry_research_job(
    job_id: UUID,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchJobDetailResponse:
    return await service.retry_job(db, job_id)


@router.post("/jobs/{job_id}/cancel", response_model=ResearchJobDetailResponse)
async def cancel_research_job(
    job_id: UUID,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchJobDetailResponse:
    return await service.cancel_job(db, job_id)


@router.delete("/jobs/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_research_job(
    job_id: UUID,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await service.delete_job(db, job_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/jobs/{job_id}/events")
async def stream_research_job_events(
    job_id: UUID,
    account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    # Verify existence & tenant ownership before opening SSE stream
    await service.get_job_detail(db, job_id)
    account_id = account.id

    async def event_stream() -> AsyncIterator[str]:
        seen_log_ids: set[UUID] = set()
        last_signature: tuple[object, ...] | None = None
        for _ in range(900):  # up to ~30 min at 2s intervals
            with bind_tenant_context(account_id):
                async with async_session_factory() as stream_db:
                    await set_postgres_rls_context(stream_db, account_id)
                    job_res = await stream_db.execute(
                        select(ResearchJob).where(ResearchJob.id == job_id)
                    )
                    job = job_res.scalar_one_or_none()
                    if job is None:
                        yield format_sse("done", {"status": "deleted"})
                        return

                    logs_res = await stream_db.execute(
                        select(ResearchLog)
                        .where(ResearchLog.job_id == job_id)
                        .order_by(ResearchLog.created_at.desc())
                        .limit(50)
                    )
                    new_logs = [
                        r for r in reversed(list(logs_res.scalars().all())) if r.id not in seen_log_ids
                    ]
                    for r in new_logs:
                        seen_log_ids.add(r.id)
                        yield format_sse(
                            "log",
                            ResearchLogResponse.model_validate(r).model_dump(mode="json"),
                        )

                    detail = await service.get_job_detail(stream_db, job_id)
                    sig = (
                        detail.status,
                        detail.checkpoint_stage,
                        detail.gap_round,
                        detail.source_counts.total,
                        detail.source_counts.filtered,
                        detail.source_counts.failed,
                        detail.source_counts.skipped,
                        detail.reader_output_tokens,
                        detail.writer_output_tokens,
                    )
                    if sig != last_signature:
                        last_signature = sig
                        yield format_sse("job", detail.model_dump(mode="json"))

                    if detail.status in _TERMINAL_STATUSES:
                        yield format_sse("done", {"status": detail.status})
                        return
            await asyncio.sleep(2.0)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/reports", response_model=list[ResearchReportSummaryResponse])
async def list_research_reports(
    q: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[ResearchReportSummaryResponse]:
    return await service.list_reports(db, q=q, limit=limit)


@router.get("/reports/{job_id}", response_model=ResearchReportDetailResponse)
async def get_research_report(
    job_id: UUID,
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchReportDetailResponse:
    return await service.get_report_detail(db, job_id)


@router.get("/logs", response_model=ResearchLogsPageResponse)
async def list_research_logs(
    job_id: UUID | None = Query(default=None),
    category: str | None = Query(default=None),
    level: str | None = Query(default=None),
    q: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=300),
    offset: int = Query(default=0, ge=0),
    _account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ResearchLogsPageResponse:
    return await service.list_logs(
        db,
        job_id=job_id,
        category=category,
        level=level,
        q=q,
        limit=limit,
        offset=offset,
    )

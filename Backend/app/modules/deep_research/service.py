from collections import Counter
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.exceptions import NotFoundError, ValidationError
from app.common.tenant import current_account_id
from app.modules.deep_research.models import (
    DeepResearchSettings,
    ResearchJob,
    ResearchLog,
    ResearchSource,
)
from app.modules.deep_research.pipeline import (
    append_log,
    generate_blueprint_inline,
    spawn_planning_task,
    spawn_research_task,
)
from app.modules.deep_research.schemas import (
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
    ResearchSourceResponse,
    SourceCounts,
)
from app.modules.providers.models import ProviderConfig


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise ValidationError("Active account context is required.")
    return aid


def _build_settings_response(settings: DeepResearchSettings | None) -> DeepResearchSettingsResponse:
    if settings is None:
        return DeepResearchSettingsResponse(is_configured=False)
    is_configured = bool(
        settings.reader_provider_id
        and settings.reader_model_id
        and settings.writer_provider_id
        and settings.writer_model_id
    )
    return DeepResearchSettingsResponse(
        reader_provider_id=settings.reader_provider_id,
        reader_model_id=settings.reader_model_id,
        writer_provider_id=settings.writer_provider_id,
        writer_model_id=settings.writer_model_id,
        max_gap_rounds=settings.max_gap_rounds,
        max_sources_per_round=settings.max_sources_per_round,
        max_total_sources=settings.max_total_sources,
        max_item_retries=settings.max_item_retries,
        fetch_concurrency=settings.fetch_concurrency,
        max_page_chars=settings.max_page_chars,
        is_configured=is_configured,
    )


async def get_settings(db: AsyncSession) -> DeepResearchSettingsResponse:
    res = await db.execute(select(DeepResearchSettings))
    return _build_settings_response(res.scalar_one_or_none())


async def update_settings(
    db: AsyncSession, payload: DeepResearchSettingsUpdate
) -> DeepResearchSettingsResponse:
    aid = _require_account_id()
    for pid, label in (
        (payload.reader_provider_id, "Reader"),
        (payload.writer_provider_id, "Planner/Writer"),
    ):
        if pid is not None:
            p_res = await db.execute(select(ProviderConfig).where(ProviderConfig.id == pid))
            if p_res.scalar_one_or_none() is None:
                raise ValidationError(f"Selected {label} provider was not found.")

    if payload.max_total_sources < payload.max_sources_per_round:
        raise ValidationError("max_total_sources must be >= max_sources_per_round.")

    res = await db.execute(select(DeepResearchSettings))
    row = res.scalar_one_or_none()
    if row is None:
        row = DeepResearchSettings(account_id=aid)
        db.add(row)

    row.reader_provider_id = payload.reader_provider_id
    row.reader_model_id = (payload.reader_model_id or "").strip() or None
    row.writer_provider_id = payload.writer_provider_id
    row.writer_model_id = (payload.writer_model_id or "").strip() or None
    row.max_gap_rounds = payload.max_gap_rounds
    row.max_sources_per_round = payload.max_sources_per_round
    row.max_total_sources = payload.max_total_sources
    row.max_item_retries = payload.max_item_retries
    row.fetch_concurrency = payload.fetch_concurrency
    row.max_page_chars = payload.max_page_chars
    await db.flush()

    await append_log(
        db,
        account_id=aid,
        job_id=None,
        level="info",
        category="system",
        message="Updated Deep Research settings.",
        details={
            "reader_model_id": row.reader_model_id,
            "writer_model_id": row.writer_model_id,
            "max_gap_rounds": row.max_gap_rounds,
            "max_total_sources": row.max_total_sources,
        },
    )
    return _build_settings_response(row)


async def _source_counts_for_jobs(
    db: AsyncSession, job_ids: list[UUID]
) -> dict[UUID, SourceCounts]:
    if not job_ids:
        return {}
    res = await db.execute(
        select(ResearchSource.job_id, ResearchSource.status, func.count())
        .where(ResearchSource.job_id.in_(job_ids))
        .group_by(ResearchSource.job_id, ResearchSource.status)
    )
    counts_map: dict[UUID, SourceCounts] = {jid: SourceCounts() for jid in job_ids}
    for jid, status, cnt in res.all():
        sc = counts_map[jid]
        n = int(cnt)
        sc.total += n
        if status == "pending":
            sc.pending += n
        elif status == "fetched":
            sc.fetched += n
        elif status == "filtered":
            sc.filtered += n
        elif status == "skipped":
            sc.skipped += n
        elif status == "failed":
            sc.failed += n
    return counts_map


def _to_job_summary(job: ResearchJob, counts: SourceCounts) -> ResearchJobSummaryResponse:
    return ResearchJobSummaryResponse(
        id=job.id,
        title=job.title,
        prompt=job.prompt,
        status=job.status,
        checkpoint_stage=job.checkpoint_stage,
        error_message=job.error_message,
        cancel_requested=job.cancel_requested,
        reader_provider_type=job.reader_provider_type,
        reader_model_id=job.reader_model_id,
        writer_provider_type=job.writer_provider_type,
        writer_model_id=job.writer_model_id,
        gap_round=job.gap_round,
        max_gap_rounds=job.max_gap_rounds,
        max_total_sources=job.max_total_sources,
        report_summary=job.report_summary,
        reader_input_tokens=job.reader_input_tokens,
        reader_output_tokens=job.reader_output_tokens,
        writer_input_tokens=job.writer_input_tokens,
        writer_output_tokens=job.writer_output_tokens,
        estimated_cost_usd=job.estimated_cost_usd,
        source_counts=counts,
        started_at=job.started_at,
        completed_at=job.completed_at,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


async def _get_job_or_404(db: AsyncSession, job_id: UUID) -> ResearchJob:
    res = await db.execute(select(ResearchJob).where(ResearchJob.id == job_id))
    job = res.scalar_one_or_none()
    if job is None:
        raise NotFoundError("Research job not found.")
    return job


async def list_jobs(
    db: AsyncSession,
    *,
    status: str | None = None,
    q: str | None = None,
    limit: int = 50,
) -> list[ResearchJobSummaryResponse]:
    stmt = select(ResearchJob).order_by(ResearchJob.created_at.desc()).limit(min(max(limit, 1), 100))
    if status:
        stmt = stmt.where(ResearchJob.status == status)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(ResearchJob.title.ilike(like), ResearchJob.prompt.ilike(like)))
    res = await db.execute(stmt)
    jobs = list(res.scalars().all())
    counts_map = await _source_counts_for_jobs(db, [j.id for j in jobs])
    return [_to_job_summary(j, counts_map.get(j.id, SourceCounts())) for j in jobs]


async def get_job_detail(db: AsyncSession, job_id: UUID) -> ResearchJobDetailResponse:
    job = await _get_job_or_404(db, job_id)
    src_res = await db.execute(
        select(ResearchSource)
        .where(ResearchSource.job_id == job.id)
        .order_by(ResearchSource.created_at.asc())
    )
    sources = list(src_res.scalars().all())
    counts = SourceCounts(total=len(sources))
    for s in sources:
        if s.status == "pending":
            counts.pending += 1
        elif s.status == "fetched":
            counts.fetched += 1
        elif s.status == "filtered":
            counts.filtered += 1
        elif s.status == "skipped":
            counts.skipped += 1
        elif s.status == "failed":
            counts.failed += 1

    base = _to_job_summary(job, counts)
    return ResearchJobDetailResponse(
        **base.model_dump(),
        blueprint_json=job.blueprint_json,
        pending_queries_json=list(job.pending_queries_json or []),
        report_markdown=job.report_markdown,
        citation_audit_json=job.citation_audit_json,
        max_sources_per_round=job.max_sources_per_round,
        max_item_retries=job.max_item_retries,
        fetch_concurrency=job.fetch_concurrency,
        max_page_chars=job.max_page_chars,
        sources=[ResearchSourceResponse.model_validate(s) for s in sources],
    )


async def create_job(
    db: AsyncSession, payload: ResearchJobCreate, *, launch_async: bool = True
) -> ResearchJobDetailResponse:
    aid = _require_account_id()
    set_res = await db.execute(select(DeepResearchSettings))
    settings = set_res.scalar_one_or_none()
    if (
        settings is None
        or not settings.reader_provider_id
        or not settings.reader_model_id
        or not settings.writer_provider_id
        or not settings.writer_model_id
    ):
        raise ValidationError(
            "Configure both Reader and Planner/Writer models in Settings → Deep Research first."
        )

    rp_res = await db.execute(
        select(ProviderConfig).where(ProviderConfig.id == settings.reader_provider_id)
    )
    reader_provider = rp_res.scalar_one_or_none()
    if reader_provider is None or not reader_provider.is_enabled:
        raise ValidationError("Configured Reader provider is missing or disabled.")

    wp_res = await db.execute(
        select(ProviderConfig).where(ProviderConfig.id == settings.writer_provider_id)
    )
    writer_provider = wp_res.scalar_one_or_none()
    if writer_provider is None or not writer_provider.is_enabled:
        raise ValidationError("Configured Planner/Writer provider is missing or disabled.")

    title = (payload.title or payload.prompt.strip()[:120] or "Untitled Research").strip()[:255]
    job = ResearchJob(
        account_id=aid,
        title=title,
        prompt=payload.prompt.strip(),
        status="planning",
        checkpoint_stage="planning",
        reader_provider_id=reader_provider.id,
        reader_provider_type=reader_provider.provider_type,
        reader_model_id=settings.reader_model_id,
        writer_provider_id=writer_provider.id,
        writer_provider_type=writer_provider.provider_type,
        writer_model_id=settings.writer_model_id,
        max_gap_rounds=settings.max_gap_rounds,
        max_sources_per_round=settings.max_sources_per_round,
        max_total_sources=settings.max_total_sources,
        max_item_retries=settings.max_item_retries,
        fetch_concurrency=settings.fetch_concurrency,
        max_page_chars=settings.max_page_chars,
    )
    db.add(job)
    await db.flush()

    await append_log(
        db,
        account_id=aid,
        job_id=job.id,
        level="info",
        category="planning",
        message="Created Deep Research job and queued blueprint planning.",
        details={
            "reader_model": job.reader_model_id,
            "writer_model": job.writer_model_id,
            "max_gap_rounds": job.max_gap_rounds,
            "max_total_sources": job.max_total_sources,
        },
    )
    await db.commit()

    if launch_async:
        spawn_planning_task(job.id, aid)

    return await get_job_detail(db, job.id)


async def update_blueprint(
    db: AsyncSession, job_id: UUID, blueprint: ResearchBlueprint
) -> ResearchJobDetailResponse:
    aid = _require_account_id()
    job = await _get_job_or_404(db, job_id)
    if job.status not in ("awaiting_approval", "errored"):
        raise ValidationError("Blueprint can only be edited while awaiting approval or errored.")

    bp_dict = blueprint.model_dump()
    job.blueprint_json = bp_dict
    job.title = blueprint.title[:255]
    job.pending_queries_json = list(blueprint.initial_queries)
    await append_log(
        db,
        account_id=aid,
        job_id=job.id,
        level="info",
        category="planning",
        message="Blueprint updated manually by user.",
        details={"sections": len(blueprint.sections), "initial_queries": len(blueprint.initial_queries)},
    )
    await db.flush()
    return await get_job_detail(db, job.id)


async def revise_blueprint(
    db: AsyncSession, job_id: UUID, feedback: str
) -> ResearchJobDetailResponse:
    aid = _require_account_id()
    job = await _get_job_or_404(db, job_id)
    if job.status not in ("awaiting_approval", "errored"):
        raise ValidationError("Blueprint can only be revised while awaiting approval or errored.")

    updated = await generate_blueprint_inline(db, job=job, account_id=aid, feedback=feedback)
    job.blueprint_json = updated
    job.title = updated["title"]
    job.pending_queries_json = list(updated["initial_queries"])
    job.status = "awaiting_approval"
    job.checkpoint_stage = "awaiting_approval"
    job.error_message = None
    await db.flush()
    return await get_job_detail(db, job.id)


async def start_job(
    db: AsyncSession, job_id: UUID, *, launch_async: bool = True
) -> ResearchJobDetailResponse:
    aid = _require_account_id()
    job = await _get_job_or_404(db, job_id)
    if job.status != "awaiting_approval":
        raise ValidationError("Only jobs in 'awaiting_approval' status can be started.")
    if not job.blueprint_json:
        raise ValidationError("Blueprint is missing. Regenerate or edit the blueprint first.")

    job.status = "collecting"
    job.checkpoint_stage = "collecting"
    job.cancel_requested = False
    job.error_message = None
    job.pending_queries_json = list((job.blueprint_json or {}).get("initial_queries") or [job.prompt[:200]])

    await append_log(
        db,
        account_id=aid,
        job_id=job.id,
        level="info",
        category="system",
        message="Blueprint approved. Starting research pipeline.",
        details={"initial_queries": len(job.pending_queries_json)},
    )
    await db.commit()

    if launch_async:
        spawn_research_task(job.id, aid)

    return await get_job_detail(db, job.id)


async def retry_job(
    db: AsyncSession, job_id: UUID, *, launch_async: bool = True
) -> ResearchJobDetailResponse:
    aid = _require_account_id()
    job = await _get_job_or_404(db, job_id)
    if job.status not in ("errored", "cancelled"):
        raise ValidationError("Only 'errored' or 'cancelled' jobs can be retried.")

    job.cancel_requested = False
    job.error_message = None

    if job.checkpoint_stage == "planning" or not job.blueprint_json:
        job.status = "planning"
        job.checkpoint_stage = "planning"
        await append_log(
            db,
            account_id=aid,
            job_id=job.id,
            level="warning",
            category="retry",
            message="Retrying job from 'planning' checkpoint.",
        )
        await db.commit()
        if launch_async:
            spawn_planning_task(job.id, aid)
    elif job.checkpoint_stage == "awaiting_approval":
        job.status = "awaiting_approval"
        await append_log(
            db,
            account_id=aid,
            job_id=job.id,
            level="info",
            category="retry",
            message="Restored job to 'awaiting_approval' blueprint review.",
        )
        await db.commit()
    else:
        job.status = job.checkpoint_stage
        await append_log(
            db,
            account_id=aid,
            job_id=job.id,
            level="warning",
            category="retry",
            message=f"Retrying job from '{job.checkpoint_stage}' checkpoint.",
        )
        await db.commit()
        if launch_async:
            spawn_research_task(job.id, aid)

    return await get_job_detail(db, job.id)


async def cancel_job(db: AsyncSession, job_id: UUID) -> ResearchJobDetailResponse:
    aid = _require_account_id()
    job = await _get_job_or_404(db, job_id)
    if job.status in ("completed", "cancelled"):
        return await get_job_detail(db, job.id)

    job.cancel_requested = True
    if job.status == "awaiting_approval":
        job.status = "cancelled"
    await append_log(
        db,
        account_id=aid,
        job_id=job.id,
        level="warning",
        category="system",
        message="Cancel requested by user.",
        details={"status_at_cancel": job.status},
    )
    await db.flush()
    return await get_job_detail(db, job.id)


async def delete_job(db: AsyncSession, job_id: UUID) -> None:
    job = await _get_job_or_404(db, job_id)
    await db.delete(job)
    await db.flush()


async def list_reports(
    db: AsyncSession, *, q: str | None = None, limit: int = 50
) -> list[ResearchReportSummaryResponse]:
    stmt = (
        select(ResearchJob)
        .where(ResearchJob.status == "completed", ResearchJob.report_markdown.is_not(None))
        .order_by(ResearchJob.completed_at.desc(), ResearchJob.created_at.desc())
        .limit(min(max(limit, 1), 100))
    )
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                ResearchJob.title.ilike(like),
                ResearchJob.prompt.ilike(like),
                ResearchJob.report_summary.ilike(like),
            )
        )
    res = await db.execute(stmt)
    jobs = list(res.scalars().all())
    counts_map = await _source_counts_for_jobs(db, [j.id for j in jobs])
    items: list[ResearchReportSummaryResponse] = []
    for job in jobs:
        audit = job.citation_audit_json or {}
        cited = len(audit.get("cited_codes") or [])
        items.append(
            ResearchReportSummaryResponse(
                id=job.id,
                title=job.title,
                prompt=job.prompt,
                report_summary=job.report_summary,
                reader_model_id=job.reader_model_id,
                writer_model_id=job.writer_model_id,
                gap_round=job.gap_round,
                max_gap_rounds=job.max_gap_rounds,
                source_count=counts_map.get(job.id, SourceCounts()).filtered,
                cited_count=cited,
                reader_input_tokens=job.reader_input_tokens,
                reader_output_tokens=job.reader_output_tokens,
                writer_input_tokens=job.writer_input_tokens,
                writer_output_tokens=job.writer_output_tokens,
                estimated_cost_usd=job.estimated_cost_usd,
                completed_at=job.completed_at,
                created_at=job.created_at,
            )
        )
    return items


async def get_report_detail(db: AsyncSession, job_id: UUID) -> ResearchReportDetailResponse:
    job = await _get_job_or_404(db, job_id)
    if job.status != "completed" or not job.report_markdown:
        raise NotFoundError("Report is not ready yet for this job.")

    src_res = await db.execute(
        select(ResearchSource)
        .where(ResearchSource.job_id == job.id)
        .order_by(ResearchSource.created_at.asc())
    )
    sources = list(src_res.scalars().all())

    log_res = await db.execute(
        select(ResearchLog.level, func.count())
        .where(ResearchLog.job_id == job.id)
        .group_by(ResearchLog.level)
    )
    log_counts = dict(Counter({lvl: int(cnt) for lvl, cnt in log_res.all()}))
    audit = job.citation_audit_json or {}

    return ResearchReportDetailResponse(
        id=job.id,
        title=job.title,
        prompt=job.prompt,
        report_summary=job.report_summary,
        report_markdown=job.report_markdown,
        blueprint_json=job.blueprint_json,
        citation_audit_json=audit,
        reader_model_id=job.reader_model_id,
        writer_model_id=job.writer_model_id,
        gap_round=job.gap_round,
        max_gap_rounds=job.max_gap_rounds,
        source_count=sum(1 for s in sources if s.status == "filtered"),
        cited_count=len(audit.get("cited_codes") or []),
        reader_input_tokens=job.reader_input_tokens,
        reader_output_tokens=job.reader_output_tokens,
        writer_input_tokens=job.writer_input_tokens,
        writer_output_tokens=job.writer_output_tokens,
        estimated_cost_usd=job.estimated_cost_usd,
        completed_at=job.completed_at,
        created_at=job.created_at,
        sources=[ResearchSourceResponse.model_validate(s) for s in sources],
        log_counts=log_counts,
    )


async def list_logs(
    db: AsyncSession,
    *,
    job_id: UUID | None = None,
    category: str | None = None,
    level: str | None = None,
    q: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> ResearchLogsPageResponse:
    conditions = []
    if job_id is not None:
        conditions.append(ResearchLog.job_id == job_id)
    if category:
        conditions.append(ResearchLog.category == category)
    if level:
        conditions.append(ResearchLog.level == level)
    if q and q.strip():
        conditions.append(ResearchLog.message.ilike(f"%{q.strip()}%"))

    count_stmt = select(func.count()).select_from(ResearchLog)
    data_stmt = select(ResearchLog).order_by(ResearchLog.created_at.desc())
    for cond in conditions:
        count_stmt = count_stmt.where(cond)
        data_stmt = data_stmt.where(cond)

    total = int((await db.execute(count_stmt)).scalar_one() or 0)
    capped_limit = min(max(limit, 1), 300)
    safe_offset = max(offset, 0)
    rows = list((await db.execute(data_stmt.limit(capped_limit).offset(safe_offset))).scalars().all())
    return ResearchLogsPageResponse(
        items=[ResearchLogResponse.model_validate(r) for r in rows],
        total=total,
        limit=capped_limit,
        offset=safe_offset,
    )

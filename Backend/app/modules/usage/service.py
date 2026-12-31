import json
import re
import time
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from langchain_core.messages import HumanMessage, SystemMessage
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import utcnow
from app.common.exceptions import ValidationError
from app.common.llm import build_chat_model
from app.common.tenant import current_account_id
from app.modules.deep_research.models import ResearchJob
from app.modules.providers.models import ProviderConfig
from app.modules.providers.schemas import resolve_active_models
from app.modules.providers.service import get_or_create_tool_settings
from app.modules.usage.models import ModelPricing, UsageEvent
from app.modules.usage.schemas import (
    FetchAllModelPricingResponse,
    FetchModelPricingResult,
    ModelPricingRead,
    UsageBreakdownItem,
    UsageDailyItem,
    UsageSummaryResponse,
)
from app.tools import ToolRuntimeContext
from app.tools.web_search import run_web_search

_ZERO = Decimal("0.000000")
_QUANT = Decimal("0.000001")
_MILLION = Decimal("1000000")
_MAX_RATE_USD = Decimal("100000")

_PROVIDER_SEARCH_HINTS: dict[str, str] = {
    "openai": "OpenAI",
    "anthropic": "Anthropic",
    "google": "Google Gemini",
    "mistral": "Mistral AI",
}


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    return aid


def _normalize_model_id(model_id: str) -> str:
    return model_id.strip()


def calculate_token_cost_usd(
    *,
    input_tokens: int,
    output_tokens: int,
    reasoning_tokens: int = 0,
    input_per_1m_usd: Decimal,
    output_per_1m_usd: Decimal,
) -> Decimal:
    """Compute exact USD cost from token counts and per-1M rates.

    Cached tokens are intentionally billed at the standard input rate (no discount).
    OpenAI, Google Gemini, and Anthropic already include reasoning/thinking tokens inside
    ``output_tokens``; ``max(output_tokens, reasoning_tokens)`` prevents double-counting
    while still billing reasoning tokens if a provider reports only the reasoning field.
    """
    billable_in = Decimal(max(0, input_tokens))
    billable_out = Decimal(max(0, output_tokens, reasoning_tokens))
    cost = (billable_in * Decimal(input_per_1m_usd) / _MILLION) + (
        billable_out * Decimal(output_per_1m_usd) / _MILLION
    )
    return cost.quantize(_QUANT)


def _lookup_pricing_in_map(
    pricing_map: dict[str, ModelPricing], model_id: str
) -> ModelPricing | None:
    clean = _normalize_model_id(model_id)
    if clean in pricing_map:
        return pricing_map[clean]
    low = clean.lower()
    for key, row in pricing_map.items():
        if key.lower() == low:
            return row
    return None


async def list_model_pricing(db: AsyncSession) -> list[ModelPricing]:
    res = await db.execute(select(ModelPricing).order_by(ModelPricing.model_id.asc()))
    return list(res.scalars().all())


async def get_model_pricing_map(db: AsyncSession) -> dict[str, ModelPricing]:
    rows = await list_model_pricing(db)
    return {row.model_id: row for row in rows}


async def compute_model_cost_usd(
    db: AsyncSession,
    *,
    model_id: str,
    input_tokens: int,
    output_tokens: int,
    reasoning_tokens: int = 0,
    pricing_map: dict[str, ModelPricing] | None = None,
) -> Decimal:
    """Compute USD cost for a model call from the account's stored ``model_pricing`` table."""
    pmap = pricing_map if pricing_map is not None else await get_model_pricing_map(db)
    row = _lookup_pricing_in_map(pmap, model_id)
    if row is None:
        return _ZERO
    return calculate_token_cost_usd(
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        reasoning_tokens=reasoning_tokens,
        input_per_1m_usd=row.input_per_1m_usd,
        output_per_1m_usd=row.output_per_1m_usd,
    )


async def _recalculate_costs_for_model(
    db: AsyncSession,
    *,
    model_id: str,
    pricing_map: dict[str, ModelPricing] | None = None,
) -> tuple[int, int]:
    """Recompute persisted ``estimated_cost_usd`` for all historical events and research jobs."""
    pmap = pricing_map if pricing_map is not None else await get_model_pricing_map(db)
    low = _normalize_model_id(model_id).lower()
    rate_row = _lookup_pricing_in_map(pmap, model_id)

    ev_res = await db.execute(select(UsageEvent).where(func.lower(UsageEvent.model_id) == low))
    events = list(ev_res.scalars().all())
    for ev in events:
        if rate_row is None:
            ev.estimated_cost_usd = _ZERO
        else:
            ev.estimated_cost_usd = calculate_token_cost_usd(
                input_tokens=ev.input_tokens,
                output_tokens=ev.output_tokens,
                reasoning_tokens=ev.reasoning_tokens,
                input_per_1m_usd=rate_row.input_per_1m_usd,
                output_per_1m_usd=rate_row.output_per_1m_usd,
            )

    job_res = await db.execute(
        select(ResearchJob).where(
            or_(
                func.lower(ResearchJob.reader_model_id) == low,
                func.lower(ResearchJob.writer_model_id) == low,
            )
        )
    )
    jobs = list(job_res.scalars().all())
    for job in jobs:
        reader_rate = _lookup_pricing_in_map(pmap, job.reader_model_id)
        writer_rate = _lookup_pricing_in_map(pmap, job.writer_model_id)
        reader_cost = (
            calculate_token_cost_usd(
                input_tokens=job.reader_input_tokens,
                output_tokens=job.reader_output_tokens,
                input_per_1m_usd=reader_rate.input_per_1m_usd,
                output_per_1m_usd=reader_rate.output_per_1m_usd,
            )
            if reader_rate is not None
            else _ZERO
        )
        writer_cost = (
            calculate_token_cost_usd(
                input_tokens=job.writer_input_tokens,
                output_tokens=job.writer_output_tokens,
                input_per_1m_usd=writer_rate.input_per_1m_usd,
                output_per_1m_usd=writer_rate.output_per_1m_usd,
            )
            if writer_rate is not None
            else _ZERO
        )
        job.estimated_cost_usd = (reader_cost + writer_cost).quantize(_QUANT)

    await db.flush()
    return len(events), len(jobs)


async def upsert_model_pricing(
    db: AsyncSession,
    *,
    model_id: str,
    provider_type: str | None = None,
    input_per_1m_usd: Decimal,
    output_per_1m_usd: Decimal,
    source: str = "manual",
    source_url: str | None = None,
    source_note: str | None = None,
) -> tuple[ModelPricing, int, int]:
    """Create or update a model's stored price and recalculate all historical costs."""
    aid = _require_account_id()
    clean_id = _normalize_model_id(model_id)
    if not clean_id:
        raise ValidationError("model_id is required.")

    in_rate = Decimal(input_per_1m_usd).quantize(_QUANT)
    out_rate = Decimal(output_per_1m_usd).quantize(_QUANT)
    if in_rate < 0 or out_rate < 0:
        raise ValidationError("Token prices cannot be negative.")
    if in_rate > _MAX_RATE_USD or out_rate > _MAX_RATE_USD:
        raise ValidationError("Token prices exceed the allowed maximum.")

    existing_res = await db.execute(
        select(ModelPricing).where(func.lower(ModelPricing.model_id) == clean_id.lower())
    )
    row = existing_res.scalar_one_or_none()
    now = utcnow()
    if row is None:
        row = ModelPricing(
            account_id=aid,
            model_id=clean_id,
            provider_type=(provider_type or "").strip() or None,
            input_per_1m_usd=in_rate,
            output_per_1m_usd=out_rate,
            source=source,
            source_url=(source_url or "").strip()[:512] or None,
            source_note=(source_note or "").strip()[:512] or None,
            fetched_at=now,
        )
        db.add(row)
    else:
        if provider_type and provider_type.strip():
            row.provider_type = provider_type.strip()
        row.input_per_1m_usd = in_rate
        row.output_per_1m_usd = out_rate
        row.source = source
        row.source_url = (source_url or "").strip()[:512] or None
        row.source_note = (source_note or "").strip()[:512] or None
        row.fetched_at = now

    await db.flush()
    await db.refresh(row)

    pmap = await get_model_pricing_map(db)
    updated_events, updated_jobs = await _recalculate_costs_for_model(
        db, model_id=row.model_id, pricing_map=pmap
    )
    return row, updated_events, updated_jobs


async def delete_model_pricing(db: AsyncSession, *, model_id: str) -> tuple[bool, int, int]:
    """Delete a model's stored price and reset historical costs for that model to $0."""
    clean_id = _normalize_model_id(model_id)
    res = await db.execute(
        select(ModelPricing).where(func.lower(ModelPricing.model_id) == clean_id.lower())
    )
    row = res.scalar_one_or_none()
    if row is None:
        return False, 0, 0

    stored_model_id = row.model_id
    await db.delete(row)
    await db.flush()

    pmap = await get_model_pricing_map(db)
    updated_events, updated_jobs = await _recalculate_costs_for_model(
        db, model_id=stored_model_id, pricing_map=pmap
    )
    return True, updated_events, updated_jobs


def _pick_model_for_provider(provider: ProviderConfig) -> str | None:
    active = resolve_active_models(
        provider.models_json,
        provider.custom_models_json,
        provider.enabled_models_json,
        provider.default_model,
    )
    if active:
        return active[0]
    if provider.default_model and provider.default_model.strip():
        return provider.default_model.strip()
    if provider.models_json:
        return provider.models_json[0]
    if provider.custom_models_json:
        return provider.custom_models_json[0]
    return None


async def _resolve_parser_llm(db: AsyncSession) -> tuple[ProviderConfig, str]:
    """Pick the configured utility LLM (or default enabled provider/model) to parse snippets."""
    tool_settings = await get_or_create_tool_settings(db)
    if tool_settings.title_provider_id and tool_settings.title_model:
        p_res = await db.execute(
            select(ProviderConfig).where(ProviderConfig.id == tool_settings.title_provider_id)
        )
        configured = p_res.scalar_one_or_none()
        if configured is not None and configured.is_enabled:
            return configured, tool_settings.title_model

    p_res = await db.execute(
        select(ProviderConfig)
        .where(ProviderConfig.is_enabled.is_(True))
        .order_by(ProviderConfig.is_default.desc(), ProviderConfig.created_at.asc())
    )
    for candidate in p_res.scalars().all():
        model_id = _pick_model_for_provider(candidate)
        if model_id:
            return candidate, model_id

    raise ValidationError(
        "Configure and enable at least one LLM provider model to parse web pricing results."
    )


def _extract_response_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and item.get("text"):
                parts.append(str(item["text"]))
        return "\n".join(parts)
    return str(content or "")


def _parse_rate(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float, Decimal)):
        try:
            dec = Decimal(str(value))
        except InvalidOperation:
            return None
    elif isinstance(value, str):
        cleaned = value.strip().replace("$", "").replace(",", "")
        match = re.search(r"^\d+(?:\.\d+)?$", cleaned)
        if not match:
            return None
        try:
            dec = Decimal(match.group(0))
        except InvalidOperation:
            return None
    else:
        return None

    if dec < 0 or dec > _MAX_RATE_USD:
        return None
    return dec.quantize(_QUANT)


def _parse_pricing_json(raw_text: str) -> dict[str, Any] | None:
    text = raw_text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if not match:
            return None
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError:
            return None


def _build_search_query(model_id: str, provider_type: str | None) -> str:
    hint = _PROVIDER_SEARCH_HINTS.get((provider_type or "").lower(), "")
    clean_model = model_id.strip()
    if hint and hint.lower() not in clean_model.lower():
        return f"{hint} {clean_model} API pricing per 1M tokens input output USD"
    return f"{clean_model} API pricing per 1M tokens input output USD"


async def _find_provider_type_for_model(db: AsyncSession, model_id: str) -> str | None:
    res = await db.execute(
        select(UsageEvent.provider_type)
        .where(func.lower(UsageEvent.model_id) == model_id.lower())
        .order_by(UsageEvent.created_at.desc())
        .limit(1)
    )
    return res.scalar_one_or_none()


async def fetch_and_store_model_pricing(
    db: AsyncSession,
    *,
    model_id: str,
    provider_type: str | None = None,
) -> FetchModelPricingResult:
    """Search the web (snippets only), extract input/output USD per 1M with an LLM, and store."""
    aid = _require_account_id()
    clean_id = _normalize_model_id(model_id)
    if not clean_id:
        return FetchModelPricingResult(
            status="error", model_id=model_id, message="Model ID is empty."
        )

    resolved_provider_type = (provider_type or "").strip() or await _find_provider_type_for_model(
        db, clean_id
    )
    tool_settings = await get_or_create_tool_settings(db)
    parser_provider, parser_model = await _resolve_parser_llm(db)

    ctx = ToolRuntimeContext(account_id=aid, db=db, tool_settings=tool_settings)
    query = _build_search_query(clean_id, resolved_provider_type)
    search_payload = await run_web_search(ctx, query=query, max_results=8)
    results = list(search_payload.get("results") or [])

    if not results:
        fallback_query = f"{clean_id} token pricing input output"
        search_payload = await run_web_search(ctx, query=fallback_query, max_results=8)
        results = list(search_payload.get("results") or [])

    if not results:
        return FetchModelPricingResult(
            status="not_found",
            model_id=clean_id,
            message="Web search returned no results for this model.",
        )

    valid_urls = {str(r.get("url") or "").strip() for r in results if r.get("url")}
    formatted_results = "\n\n".join(
        f"[{idx + 1}] {r.get('title', '')}\n"
        f"URL: {r.get('url', '')}\n"
        f"Snippet: {r.get('snippet', '')}"
        for idx, r in enumerate(results[:8])
    )

    system_prompt = (
        "You extract LLM API token pricing ONLY from the provided web search results.\n"
        "Return strict JSON with NO markdown fences and NO extra commentary:\n"
        "{\n"
        '  "found": true,\n'
        '  "input_per_1m_usd": 2.50,\n'
        '  "output_per_1m_usd": 10.00,\n'
        '  "source_url": "https://...",\n'
        '  "source_note": "brief note"\n'
        "}\n"
        "Rules:\n"
        "- Return standard pay-as-you-go text API prices in USD per 1 MILLION tokens.\n"
        "- Ignore cached input prices, prompt-caching write fees, and batch API discounts.\n"
        "- Reasoning/thinking tokens are billed at the standard output rate.\n"
        "- If a snippet lists price per 1,000 (1K) tokens, multiply by 1000 to convert to per 1M.\n"
        "- Prefer official provider pricing pages or reputable aggregators on disagreements.\n"
        "- source_url must be copied verbatim from one of the provided URLs.\n"
        "- If the snippets do NOT clearly state BOTH input and output prices for this exact model, "
        'return {"found": false, "source_note": "why not found"}. Do NOT guess.'
    )
    provider_hint = _PROVIDER_SEARCH_HINTS.get(
        (resolved_provider_type or "").lower(), resolved_provider_type or "unknown"
    )
    user_prompt = (
        f"Target model: {clean_id}\n"
        f"Provider hint: {provider_hint}\n\n"
        f"Web search results (via {search_payload.get('provider', 'web')}):\n{formatted_results}"
    )

    llm = build_chat_model(
        parser_provider,
        account_id=aid,
        model_id=parser_model,
        temperature=0.0,
        max_tokens=300,
        streaming=False,
    )
    t0 = time.monotonic()
    resp = await llm.ainvoke(
        [SystemMessage(content=system_prompt), HumanMessage(content=user_prompt)]
    )
    latency_ms = int((time.monotonic() - t0) * 1000)

    usage = getattr(resp, "usage_metadata", None) or {}
    out_details = usage.get("output_token_details") or {}
    in_details = usage.get("input_token_details") or {}
    await record_usage_event(
        db,
        provider_type=parser_provider.provider_type,
        model_id=parser_model,
        call_type="pricing_lookup",
        input_tokens=int(usage.get("input_tokens") or 0),
        output_tokens=int(usage.get("output_tokens") or 0),
        cached_tokens=int(in_details.get("cache_read") or 0),
        reasoning_tokens=int(out_details.get("reasoning") or 0),
        latency_ms=latency_ms,
    )

    raw_text = _extract_response_text(getattr(resp, "content", ""))
    parsed = _parse_pricing_json(raw_text)
    if not parsed:
        return FetchModelPricingResult(
            status="error",
            model_id=clean_id,
            message="Could not parse structured pricing JSON from LLM response.",
        )

    if not parsed.get("found"):
        return FetchModelPricingResult(
            status="not_found",
            model_id=clean_id,
            message=str(
                parsed.get("source_note") or "Pricing not clearly found in search results."
            ),
        )

    in_rate = _parse_rate(parsed.get("input_per_1m_usd"))
    out_rate = _parse_rate(parsed.get("output_per_1m_usd"))
    if in_rate is None or out_rate is None:
        return FetchModelPricingResult(
            status="not_found",
            model_id=clean_id,
            message="Search results did not include valid numeric input and output prices.",
        )

    raw_url = str(parsed.get("source_url") or "").strip()
    verified_url = (
        raw_url
        if raw_url in valid_urls and raw_url.startswith(("http://", "https://"))
        else (next(iter(valid_urls), None) if valid_urls else None)
    )
    note = str(
        parsed.get("source_note") or f"Extracted via {search_payload.get('provider', 'web')} search"
    ).strip()

    row, updated_events, updated_jobs = await upsert_model_pricing(
        db,
        model_id=clean_id,
        provider_type=resolved_provider_type,
        input_per_1m_usd=in_rate,
        output_per_1m_usd=out_rate,
        source="web_search",
        source_url=verified_url,
        source_note=note,
    )
    return FetchModelPricingResult(
        status="updated",
        model_id=row.model_id,
        pricing=ModelPricingRead.model_validate(row),
        message=(
            f"Found ${row.input_per_1m_usd.normalize()} in / "
            f"${row.output_per_1m_usd.normalize()} out per 1M"
        ),
        updated_events=updated_events,
        updated_jobs=updated_jobs,
    )


async def fetch_all_model_pricing(
    db: AsyncSession,
    *,
    only_missing: bool = True,
    model_ids: list[str] | None = None,
) -> FetchAllModelPricingResponse:
    """Fetch pricing for multiple models sequentially (safe for AsyncSession and search limits)."""
    targets: dict[str, str | None] = {}
    if model_ids:
        for raw in model_ids:
            clean = _normalize_model_id(raw)
            if clean and clean not in targets:
                targets[clean] = await _find_provider_type_for_model(db, clean)
    else:
        ev_res = await db.execute(select(UsageEvent.model_id, UsageEvent.provider_type).distinct())
        for mid, ptype in ev_res.all():
            clean = _normalize_model_id(mid)
            if clean and clean not in targets:
                targets[clean] = ptype

        job_res = await db.execute(
            select(
                ResearchJob.reader_model_id,
                ResearchJob.reader_provider_type,
                ResearchJob.writer_model_id,
                ResearchJob.writer_provider_type,
            )
        )
        for r_mid, r_pt, w_mid, w_pt in job_res.all():
            if r_mid and r_mid.strip() not in targets:
                targets[r_mid.strip()] = r_pt
            if w_mid and w_mid.strip() not in targets:
                targets[w_mid.strip()] = w_pt

    pricing_map = await get_model_pricing_map(db)
    results: list[FetchModelPricingResult] = []
    updated_count = 0
    failed_count = 0

    for mid, ptype in sorted(targets.items(), key=lambda x: x[0].lower()):
        if only_missing and _lookup_pricing_in_map(pricing_map, mid) is not None:
            continue
        try:
            res = await fetch_and_store_model_pricing(db, model_id=mid, provider_type=ptype)
        except ValidationError:
            raise
        except Exception as exc:
            res = FetchModelPricingResult(
                status="error",
                model_id=mid,
                message=str(exc)[:240],
            )
        results.append(res)
        if res.status == "updated":
            updated_count += 1
        else:
            failed_count += 1

    return FetchAllModelPricingResponse(
        results=results,
        updated_count=updated_count,
        failed_count=failed_count,
    )


async def record_usage_event(
    db: AsyncSession,
    *,
    provider_type: str,
    model_id: str,
    call_type: str = "chat",
    input_tokens: int = 0,
    output_tokens: int = 0,
    cached_tokens: int = 0,
    reasoning_tokens: int = 0,
    latency_ms: int = 0,
    chat_id: UUID | None = None,
    agent_id: UUID | None = None,
) -> UsageEvent:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    safe_in = max(0, input_tokens)
    safe_out = max(0, output_tokens)
    safe_cached = max(0, cached_tokens)
    safe_reasoning = max(0, reasoning_tokens)
    cost = await compute_model_cost_usd(
        db,
        model_id=model_id,
        input_tokens=safe_in,
        output_tokens=safe_out,
        reasoning_tokens=safe_reasoning,
    )
    event = UsageEvent(
        account_id=aid,
        chat_id=chat_id,
        agent_id=agent_id,
        provider_type=provider_type,
        model_id=model_id,
        call_type=call_type,
        input_tokens=safe_in,
        output_tokens=safe_out,
        cached_tokens=safe_cached,
        reasoning_tokens=safe_reasoning,
        latency_ms=max(0, latency_ms),
        estimated_cost_usd=cost,
    )
    db.add(event)
    await db.flush()
    return event


async def list_usage_events(
    db: AsyncSession, *, limit: int = 50, offset: int = 0
) -> list[UsageEvent]:
    res = await db.execute(
        select(UsageEvent)
        .order_by(UsageEvent.created_at.desc())
        .limit(min(limit, 200))
        .offset(max(offset, 0))
    )
    return list(res.scalars().all())


async def get_usage_summary(db: AsyncSession, *, days: int = 30) -> UsageSummaryResponse:
    since = utcnow() - timedelta(days=days)
    res = await db.execute(
        select(UsageEvent)
        .where(UsageEvent.created_at >= since)
        .order_by(UsageEvent.created_at.asc())
    )
    rows = list(res.scalars().all())
    pricing_map = await get_model_pricing_map(db)

    by_model: dict[str, dict[str, Any]] = defaultdict(
        lambda: {
            "requests": 0,
            "in": 0,
            "out": 0,
            "reasoning": 0,
            "cost": Decimal("0"),
            "provider_type": None,
        }
    )
    by_provider: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"requests": 0, "in": 0, "out": 0, "reasoning": 0, "cost": Decimal("0")}
    )
    daily: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"requests": 0, "in": 0, "out": 0, "cost": Decimal("0")}
    )

    total_in = total_out = total_cached = total_reasoning = 0
    total_cost = Decimal("0")

    for r in rows:
        price_row = _lookup_pricing_in_map(pricing_map, r.model_id)
        if price_row is not None:
            row_cost = calculate_token_cost_usd(
                input_tokens=r.input_tokens,
                output_tokens=r.output_tokens,
                reasoning_tokens=r.reasoning_tokens,
                input_per_1m_usd=price_row.input_per_1m_usd,
                output_per_1m_usd=price_row.output_per_1m_usd,
            )
        else:
            row_cost = _ZERO

        total_in += r.input_tokens
        total_out += r.output_tokens
        total_cached += r.cached_tokens
        total_reasoning += r.reasoning_tokens
        total_cost += row_cost

        by_model[r.model_id]["provider_type"] = r.provider_type
        by_model[r.model_id]["requests"] += 1
        by_model[r.model_id]["in"] += r.input_tokens
        by_model[r.model_id]["out"] += r.output_tokens
        by_model[r.model_id]["reasoning"] += r.reasoning_tokens
        by_model[r.model_id]["cost"] += row_cost

        by_provider[r.provider_type]["requests"] += 1
        by_provider[r.provider_type]["in"] += r.input_tokens
        by_provider[r.provider_type]["out"] += r.output_tokens
        by_provider[r.provider_type]["reasoning"] += r.reasoning_tokens
        by_provider[r.provider_type]["cost"] += row_cost

        day_key = r.created_at.strftime("%Y-%m-%d")
        daily[day_key]["requests"] += 1
        daily[day_key]["in"] += r.input_tokens
        daily[day_key]["out"] += r.output_tokens
        daily[day_key]["cost"] += row_cost

    model_items: list[UsageBreakdownItem] = []
    unpriced_models_count = 0
    for k, v in sorted(
        by_model.items(), key=lambda x: (x[1]["cost"], x[1]["in"] + x[1]["out"]), reverse=True
    ):
        price_row = _lookup_pricing_in_map(pricing_map, k)
        if price_row is None:
            unpriced_models_count += 1
        model_items.append(
            UsageBreakdownItem(
                key=k,
                provider_type=v["provider_type"],
                requests=v["requests"],
                input_tokens=v["in"],
                output_tokens=v["out"],
                reasoning_tokens=v["reasoning"],
                estimated_cost_usd=v["cost"].quantize(_QUANT),
                has_pricing=price_row is not None,
                input_per_1m_usd=price_row.input_per_1m_usd if price_row is not None else None,
                output_per_1m_usd=price_row.output_per_1m_usd if price_row is not None else None,
                pricing_source=price_row.source if price_row is not None else None,
                pricing_source_url=price_row.source_url if price_row is not None else None,
                pricing_source_note=price_row.source_note if price_row is not None else None,
                pricing_fetched_at=price_row.fetched_at if price_row is not None else None,
            )
        )

    return UsageSummaryResponse(
        days=days,
        total_requests=len(rows),
        total_input_tokens=total_in,
        total_output_tokens=total_out,
        total_cached_tokens=total_cached,
        total_reasoning_tokens=total_reasoning,
        total_cost_usd=total_cost.quantize(_QUANT),
        unpriced_models_count=unpriced_models_count,
        by_model=model_items,
        by_provider=[
            UsageBreakdownItem(
                key=k,
                provider_type=k,
                requests=v["requests"],
                input_tokens=v["in"],
                output_tokens=v["out"],
                reasoning_tokens=v["reasoning"],
                estimated_cost_usd=v["cost"].quantize(_QUANT),
            )
            for k, v in sorted(by_provider.items(), key=lambda x: x[1]["cost"], reverse=True)
        ],
        daily=[
            UsageDailyItem(
                date=k,
                requests=v["requests"],
                input_tokens=v["in"],
                output_tokens=v["out"],
                estimated_cost_usd=v["cost"].quantize(_QUANT),
            )
            for k, v in sorted(daily.items())
        ],
    )

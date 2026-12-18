from collections import defaultdict
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import utcnow
from app.common.tenant import current_account_id
from app.modules.usage.models import UsageEvent
from app.modules.usage.schemas import (
    UsageBreakdownItem,
    UsageDailyItem,
    UsageSummaryResponse,
)

# Approximate USD per 1M tokens: (input_per_1m, output_per_1m)
MODEL_PRICING_PER_1M: dict[str, tuple[Decimal, Decimal]] = {
    "gpt-4o": (Decimal("2.50"), Decimal("10.00")),
    "gpt-4o-mini": (Decimal("0.15"), Decimal("0.60")),
    "gpt-4.1": (Decimal("2.00"), Decimal("8.00")),
    "o3-mini": (Decimal("1.10"), Decimal("4.40")),
    "claude-sonnet-4-20250514": (Decimal("3.00"), Decimal("15.00")),
    "claude-3-7-sonnet-latest": (Decimal("3.00"), Decimal("15.00")),
    "claude-3-5-haiku-latest": (Decimal("0.80"), Decimal("4.00")),
    "gemini-2.5-pro": (Decimal("1.25"), Decimal("10.00")),
    "gemini-2.5-flash": (Decimal("0.15"), Decimal("0.60")),
    "gemini-2.0-flash": (Decimal("0.10"), Decimal("0.40")),
    "mistral-large-latest": (Decimal("2.00"), Decimal("6.00")),
    "mistral-small-latest": (Decimal("0.10"), Decimal("0.30")),
    "codestral-latest": (Decimal("0.30"), Decimal("0.90")),
}


def estimate_token_cost_usd(
    model_id: str, input_tokens: int, output_tokens: int
) -> Decimal:
    """Estimate USD cost for a model call from known pricing prefixes."""
    normalized = model_id.lower().split("/")[-1]
    rates = MODEL_PRICING_PER_1M.get(normalized)
    if rates is None:
        for prefix, pair in MODEL_PRICING_PER_1M.items():
            if normalized.startswith(prefix):
                rates = pair
                break
    if rates is None:
        return Decimal("0.000000")

    in_rate, out_rate = rates
    million = Decimal("1000000")
    cost = (Decimal(input_tokens) * in_rate / million) + (
        Decimal(output_tokens) * out_rate / million
    )
    return cost.quantize(Decimal("0.000001"))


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
    cost = estimate_token_cost_usd(model_id, input_tokens, output_tokens)
    event = UsageEvent(
        account_id=aid,
        chat_id=chat_id,
        agent_id=agent_id,
        provider_type=provider_type,
        model_id=model_id,
        call_type=call_type,
        input_tokens=max(0, input_tokens),
        output_tokens=max(0, output_tokens),
        cached_tokens=max(0, cached_tokens),
        reasoning_tokens=max(0, reasoning_tokens),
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

    by_model: dict[str, dict] = defaultdict(
        lambda: {"requests": 0, "in": 0, "out": 0, "cost": Decimal("0")}
    )
    by_provider: dict[str, dict] = defaultdict(
        lambda: {"requests": 0, "in": 0, "out": 0, "cost": Decimal("0")}
    )
    daily: dict[str, dict] = defaultdict(
        lambda: {"requests": 0, "in": 0, "out": 0, "cost": Decimal("0")}
    )

    total_in = total_out = total_cached = total_reasoning = 0
    total_cost = Decimal("0")

    for r in rows:
        total_in += r.input_tokens
        total_out += r.output_tokens
        total_cached += r.cached_tokens
        total_reasoning += r.reasoning_tokens
        total_cost += Decimal(r.estimated_cost_usd)

        for bucket, key in (
            (by_model, r.model_id),
            (by_provider, r.provider_type),
            (daily, r.created_at.strftime("%Y-%m-%d")),
        ):
            bucket[key]["requests"] += 1
            bucket[key]["in"] += r.input_tokens
            bucket[key]["out"] += r.output_tokens
            bucket[key]["cost"] += Decimal(r.estimated_cost_usd)

    return UsageSummaryResponse(
        days=days,
        total_requests=len(rows),
        total_input_tokens=total_in,
        total_output_tokens=total_out,
        total_cached_tokens=total_cached,
        total_reasoning_tokens=total_reasoning,
        total_cost_usd=total_cost.quantize(Decimal("0.000001")),
        by_model=[
            UsageBreakdownItem(
                key=k,
                requests=v["requests"],
                input_tokens=v["in"],
                output_tokens=v["out"],
                estimated_cost_usd=v["cost"].quantize(Decimal("0.000001")),
            )
            for k, v in sorted(by_model.items(), key=lambda x: x[1]["cost"], reverse=True)
        ],
        by_provider=[
            UsageBreakdownItem(
                key=k,
                requests=v["requests"],
                input_tokens=v["in"],
                output_tokens=v["out"],
                estimated_cost_usd=v["cost"].quantize(Decimal("0.000001")),
            )
            for k, v in sorted(by_provider.items(), key=lambda x: x[1]["cost"], reverse=True)
        ],
        daily=[
            UsageDailyItem(
                date=k,
                requests=v["requests"],
                input_tokens=v["in"],
                output_tokens=v["out"],
                estimated_cost_usd=v["cost"].quantize(Decimal("0.000001")),
            )
            for k, v in sorted(daily.items())
        ],
    )

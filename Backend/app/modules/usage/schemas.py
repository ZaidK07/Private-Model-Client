from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class UsageEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    chat_id: UUID | None
    agent_id: UUID | None
    provider_type: str
    model_id: str
    call_type: str
    input_tokens: int
    output_tokens: int
    cached_tokens: int
    reasoning_tokens: int
    latency_ms: int
    estimated_cost_usd: Decimal
    created_at: datetime


class UsageBreakdownItem(BaseModel):
    key: str
    requests: int
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: Decimal


class UsageDailyItem(BaseModel):
    date: str
    requests: int
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: Decimal


class UsageSummaryResponse(BaseModel):
    days: int
    total_requests: int
    total_input_tokens: int
    total_output_tokens: int
    total_cached_tokens: int
    total_reasoning_tokens: int
    total_cost_usd: Decimal
    by_model: list[UsageBreakdownItem]
    by_provider: list[UsageBreakdownItem]
    daily: list[UsageDailyItem]

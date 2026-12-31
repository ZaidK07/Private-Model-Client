from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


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


class ModelPricingRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    model_id: str
    provider_type: str | None
    input_per_1m_usd: Decimal
    output_per_1m_usd: Decimal
    source: str
    source_url: str | None
    source_note: str | None
    fetched_at: datetime
    created_at: datetime
    updated_at: datetime


class ModelPricingUpsert(BaseModel):
    model_id: str = Field(min_length=1, max_length=160)
    provider_type: str | None = Field(default=None, max_length=40)
    input_per_1m_usd: Decimal = Field(ge=Decimal("0"), le=Decimal("100000"))
    output_per_1m_usd: Decimal = Field(ge=Decimal("0"), le=Decimal("100000"))
    source_note: str | None = Field(default=None, max_length=512)


class ModelPricingMutateResponse(BaseModel):
    pricing: ModelPricingRead
    updated_events: int
    updated_jobs: int


class ModelPricingDeleteResponse(BaseModel):
    deleted: bool
    model_id: str
    updated_events: int
    updated_jobs: int


class FetchModelPricingRequest(BaseModel):
    model_id: str = Field(min_length=1, max_length=160)
    provider_type: str | None = Field(default=None, max_length=40)


class FetchModelPricingResult(BaseModel):
    status: Literal["updated", "not_found", "error"]
    model_id: str
    pricing: ModelPricingRead | None = None
    message: str | None = None
    updated_events: int = 0
    updated_jobs: int = 0


class FetchAllModelPricingRequest(BaseModel):
    only_missing: bool = True
    model_ids: list[str] | None = None


class FetchAllModelPricingResponse(BaseModel):
    results: list[FetchModelPricingResult]
    updated_count: int
    failed_count: int


class UsageBreakdownItem(BaseModel):
    key: str
    provider_type: str | None = None
    requests: int
    input_tokens: int
    output_tokens: int
    reasoning_tokens: int = 0
    estimated_cost_usd: Decimal
    has_pricing: bool = False
    input_per_1m_usd: Decimal | None = None
    output_per_1m_usd: Decimal | None = None
    pricing_source: str | None = None
    pricing_source_url: str | None = None
    pricing_source_note: str | None = None
    pricing_fetched_at: datetime | None = None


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
    unpriced_models_count: int = 0
    by_model: list[UsageBreakdownItem]
    by_provider: list[UsageBreakdownItem]
    daily: list[UsageDailyItem]

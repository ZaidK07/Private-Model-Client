from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

JobStatus = Literal[
    "planning",
    "awaiting_approval",
    "collecting",
    "gap_checking",
    "writing",
    "completed",
    "errored",
    "cancelled",
]

LogLevel = Literal["info", "warning", "error"]
LogCategory = Literal[
    "planning",
    "search",
    "fetch",
    "filter",
    "gap_check",
    "write",
    "llm",
    "retry",
    "error",
    "system",
]


class DeepResearchSettingsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    reader_provider_id: UUID | None = None
    reader_model_id: str | None = None
    writer_provider_id: UUID | None = None
    writer_model_id: str | None = None
    max_gap_rounds: int = 2
    max_sources_per_round: int = 8
    max_total_sources: int = 24
    max_item_retries: int = 3
    fetch_concurrency: int = 3
    max_page_chars: int = 18000
    is_configured: bool = False


class DeepResearchSettingsUpdate(BaseModel):
    reader_provider_id: UUID | None = None
    reader_model_id: str | None = Field(default=None, max_length=160)
    writer_provider_id: UUID | None = None
    writer_model_id: str | None = Field(default=None, max_length=160)
    max_gap_rounds: int = Field(default=2, ge=0, le=5)
    max_sources_per_round: int = Field(default=8, ge=2, le=20)
    max_total_sources: int = Field(default=24, ge=4, le=80)
    max_item_retries: int = Field(default=3, ge=1, le=5)
    fetch_concurrency: int = Field(default=3, ge=1, le=8)
    max_page_chars: int = Field(default=18000, ge=4000, le=60000)


class BlueprintSection(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    heading: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=1200)
    key_questions: list[str] = Field(default_factory=list)


class ResearchBlueprint(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    objective: str = Field(default="", max_length=2000)
    sections: list[BlueprintSection] = Field(default_factory=list)
    initial_queries: list[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=2000)


class ResearchJobCreate(BaseModel):
    prompt: str = Field(min_length=5, max_length=8000)
    title: str | None = Field(default=None, max_length=255)


class BlueprintReviseRequest(BaseModel):
    feedback: str = Field(min_length=2, max_length=4000)


class SourceCounts(BaseModel):
    total: int = 0
    pending: int = 0
    fetched: int = 0
    filtered: int = 0
    skipped: int = 0
    failed: int = 0


class ResearchSourceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    job_id: UUID
    citation_code: str
    url: str
    title: str
    domain: str
    query: str
    snippet: str
    gap_round: int
    status: str
    attempts: int
    error_message: str | None = None
    content_chars: int
    relevance_score: float
    extracted_notes_json: list[dict[str, Any]]
    created_at: datetime


class ResearchLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    job_id: UUID | None = None
    level: str
    category: str
    message: str
    duration_ms: int | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    model_id: str | None = None
    details_json: dict[str, Any] | None = None
    created_at: datetime


class ResearchJobSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    prompt: str
    status: str
    checkpoint_stage: str
    error_message: str | None = None
    cancel_requested: bool
    reader_provider_type: str
    reader_model_id: str
    writer_provider_type: str
    writer_model_id: str
    gap_round: int
    max_gap_rounds: int
    max_total_sources: int
    report_summary: str | None = None
    reader_input_tokens: int
    reader_output_tokens: int
    writer_input_tokens: int
    writer_output_tokens: int
    estimated_cost_usd: Decimal
    source_counts: SourceCounts = Field(default_factory=SourceCounts)
    started_at: datetime | None = None
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ResearchJobDetailResponse(ResearchJobSummaryResponse):
    blueprint_json: dict[str, Any] | None = None
    pending_queries_json: list[str] = Field(default_factory=list)
    report_markdown: str | None = None
    citation_audit_json: dict[str, Any] | None = None
    max_sources_per_round: int
    max_item_retries: int
    fetch_concurrency: int
    max_page_chars: int
    sources: list[ResearchSourceResponse] = Field(default_factory=list)


class ResearchReportSummaryResponse(BaseModel):
    id: UUID
    title: str
    prompt: str
    report_summary: str | None = None
    reader_model_id: str
    writer_model_id: str
    gap_round: int
    max_gap_rounds: int
    source_count: int
    cited_count: int
    reader_input_tokens: int
    reader_output_tokens: int
    writer_input_tokens: int
    writer_output_tokens: int
    estimated_cost_usd: Decimal
    completed_at: datetime | None = None
    created_at: datetime


class ResearchReportDetailResponse(ResearchReportSummaryResponse):
    report_markdown: str
    blueprint_json: dict[str, Any] | None = None
    citation_audit_json: dict[str, Any] | None = None
    sources: list[ResearchSourceResponse] = Field(default_factory=list)
    log_counts: dict[str, int] = Field(default_factory=dict)


class ResearchLogsPageResponse(BaseModel):
    items: list[ResearchLogResponse]
    total: int
    limit: int
    offset: int

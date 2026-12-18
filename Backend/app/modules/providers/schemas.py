from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

ProviderType = Literal["openai", "anthropic", "google", "mistral", "openai_compatible"]
SearchProviderType = Literal["duckduckgo", "tavily", "brave", "serper", "exa", "searxng"]
ExtractorProviderType = Literal["jina", "firecrawl"]


class ProviderConfigCreate(BaseModel):
    provider_type: ProviderType
    label: str = Field(min_length=1, max_length=120)
    api_key: str | None = Field(default=None, max_length=512)
    base_url: str | None = Field(default=None, max_length=512)
    models: list[str] = Field(default_factory=list)
    is_default: bool = False
    is_enabled: bool = True


class ProviderConfigUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=120)
    api_key: str | None = Field(default=None, max_length=512)
    base_url: str | None = Field(default=None, max_length=512)
    models: list[str] | None = None
    is_default: bool | None = None
    is_enabled: bool | None = None


class ProviderConfigRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    provider_type: str
    label: str
    key_preview: str | None
    has_api_key: bool
    base_url: str | None
    models: list[str]
    is_default: bool
    is_enabled: bool
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_orm_row(cls, row: object) -> "ProviderConfigRead":
        return cls(
            id=row.id,  # type: ignore[attr-defined]
            provider_type=row.provider_type,  # type: ignore[attr-defined]
            label=row.label,  # type: ignore[attr-defined]
            key_preview=row.key_preview,  # type: ignore[attr-defined]
            has_api_key=bool(row.encrypted_api_key),  # type: ignore[attr-defined]
            base_url=row.base_url,  # type: ignore[attr-defined]
            models=list(row.models_json or []),  # type: ignore[attr-defined]
            is_default=row.is_default,  # type: ignore[attr-defined]
            is_enabled=row.is_enabled,  # type: ignore[attr-defined]
            created_at=row.created_at,  # type: ignore[attr-defined]
            updated_at=row.updated_at,  # type: ignore[attr-defined]
        )


class ToolSettingsRead(BaseModel):
    search_provider: str
    has_search_api_key: bool
    search_key_preview: str | None
    searxng_url: str | None
    pro_extractor_provider: str | None
    has_extractor_api_key: bool
    extractor_key_preview: str | None
    embedding_provider_id: UUID | None
    embedding_model: str | None
    image_provider_id: UUID | None
    image_model: str | None
    title_provider_id: UUID | None
    title_model: str | None

    @classmethod
    def from_orm_row(cls, row: object) -> "ToolSettingsRead":
        return cls(
            search_provider=row.search_provider,  # type: ignore[attr-defined]
            has_search_api_key=bool(row.encrypted_search_api_key),  # type: ignore[attr-defined]
            search_key_preview=row.search_key_preview,  # type: ignore[attr-defined]
            searxng_url=row.searxng_url,  # type: ignore[attr-defined]
            pro_extractor_provider=row.pro_extractor_provider,  # type: ignore[attr-defined]
            has_extractor_api_key=bool(row.encrypted_extractor_api_key),  # type: ignore[attr-defined]
            extractor_key_preview=row.extractor_key_preview,  # type: ignore[attr-defined]
            embedding_provider_id=row.embedding_provider_id,  # type: ignore[attr-defined]
            embedding_model=row.embedding_model,  # type: ignore[attr-defined]
            image_provider_id=row.image_provider_id,  # type: ignore[attr-defined]
            image_model=row.image_model,  # type: ignore[attr-defined]
            title_provider_id=row.title_provider_id,  # type: ignore[attr-defined]
            title_model=row.title_model,  # type: ignore[attr-defined]
        )


class ToolSettingsUpdate(BaseModel):
    search_provider: SearchProviderType | None = None
    search_api_key: str | None = Field(default=None, max_length=512)
    clear_search_api_key: bool = False
    searxng_url: str | None = Field(default=None, max_length=512)
    pro_extractor_provider: ExtractorProviderType | None = None
    clear_pro_extractor: bool = False
    extractor_api_key: str | None = Field(default=None, max_length=512)
    embedding_provider_id: UUID | None = None
    embedding_model: str | None = Field(default=None, max_length=160)
    image_provider_id: UUID | None = None
    image_model: str | None = Field(default=None, max_length=160)
    title_provider_id: UUID | None = None
    title_model: str | None = Field(default=None, max_length=160)


class DiscoveredModelsResponse(BaseModel):
    models: list[str]
    source: str

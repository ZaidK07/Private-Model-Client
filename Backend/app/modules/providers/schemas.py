from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

ProviderType = Literal["openai", "anthropic", "google", "mistral", "openai_compatible"]
SearchProviderType = Literal["duckduckgo", "tavily", "brave", "serper", "exa", "searxng"]
ExtractorProviderType = Literal["jina", "firecrawl"]


def clean_model_ids(values: list[str] | None) -> list[str]:
    """Strip, remove empty entries, and deduplicate model IDs preserving order."""
    if not values:
        return []
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in values:
        item = raw.strip()
        if item and item not in seen:
            seen.add(item)
            cleaned.append(item)
    return cleaned


def resolve_active_models(
    models: list[str] | None,
    custom_models: list[str] | None,
    enabled_models: list[str] | None,
    default_model: str | None = None,
) -> list[str]:
    """Compute effective selectable models ordered with default_model first when present."""
    combined = clean_model_ids([*(custom_models or []), *(models or [])])
    enabled_cleaned = clean_model_ids(enabled_models)
    if not enabled_cleaned:
        return []

    enabled_set = set(enabled_cleaned)
    active = [m for m in combined if m in enabled_set]
    for extra in enabled_cleaned:
        if extra not in active:
            active.append(extra)

    dm = (default_model or "").strip()
    if dm and dm in active:
        return [dm, *[m for m in active if m != dm]]
    return active


class ProviderConfigCreate(BaseModel):
    provider_type: ProviderType
    label: str = Field(min_length=1, max_length=120)
    api_key: str | None = Field(default=None, max_length=512)
    base_url: str | None = Field(default=None, max_length=512)
    models: list[str] = Field(default_factory=list)
    custom_models: list[str] = Field(default_factory=list)
    enabled_models: list[str] = Field(default_factory=list)
    default_model: str | None = Field(default=None, max_length=160)
    is_default: bool = False
    is_enabled: bool = True


class ProviderConfigUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=120)
    api_key: str | None = Field(default=None, max_length=512)
    base_url: str | None = Field(default=None, max_length=512)
    models: list[str] | None = None
    custom_models: list[str] | None = None
    enabled_models: list[str] | None = None
    model_display_names: dict[str, str] | None = None
    default_model: str | None = Field(default=None, max_length=160)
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
    custom_models: list[str]
    enabled_models: list[str]
    model_display_names: dict[str, str] = Field(default_factory=dict)
    default_model: str | None
    active_models: list[str]
    is_default: bool
    is_enabled: bool
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_orm_row(cls, row: object) -> "ProviderConfigRead":
        models = list(row.models_json or [])  # type: ignore[attr-defined]
        custom_models = list(getattr(row, "custom_models_json", None) or [])
        enabled_models = list(getattr(row, "enabled_models_json", None) or [])
        raw_names = getattr(row, "model_display_names_json", None) or {}
        model_display_names = {
            str(k): str(v) for k, v in raw_names.items() if k and v
        } if isinstance(raw_names, dict) else {}
        default_model = getattr(row, "default_model", None)
        return cls(
            id=row.id,  # type: ignore[attr-defined]
            provider_type=row.provider_type,  # type: ignore[attr-defined]
            label=row.label,  # type: ignore[attr-defined]
            key_preview=row.key_preview,  # type: ignore[attr-defined]
            has_api_key=bool(row.encrypted_api_key),  # type: ignore[attr-defined]
            base_url=row.base_url,  # type: ignore[attr-defined]
            models=models,
            custom_models=custom_models,
            enabled_models=enabled_models,
            model_display_names=model_display_names,
            default_model=default_model,
            active_models=resolve_active_models(
                models, custom_models, enabled_models, default_model
            ),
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
    display_names: dict[str, str] = Field(default_factory=dict)
    source: str

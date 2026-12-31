from uuid import UUID

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.crypto import decrypt_secret, encrypt_secret, mask_secret
from app.common.exceptions import NotFoundError, ValidationError
from app.common.tenant import current_account_id
from app.modules.providers.models import AccountToolSettings, ProviderConfig
from app.modules.providers.schemas import (
    DiscoveredModelsResponse,
    ProviderConfigCreate,
    ProviderConfigUpdate,
    ToolSettingsUpdate,
    clean_model_ids,
)

DEFAULT_MODELS_BY_PROVIDER: dict[str, list[str]] = {
    "openai": ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "o3-mini"],
    "anthropic": [
        "claude-sonnet-4-20250514",
        "claude-3-7-sonnet-latest",
        "claude-3-5-haiku-latest",
    ],
    "google": ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"],
    "mistral": ["mistral-large-latest", "mistral-small-latest", "codestral-latest"],
    "openai_compatible": [],
}


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    return aid


async def list_providers(db: AsyncSession) -> list[ProviderConfig]:
    res = await db.execute(
        select(ProviderConfig).order_by(ProviderConfig.is_default.desc(), ProviderConfig.created_at)
    )
    return list(res.scalars().all())


async def get_provider(db: AsyncSession, provider_id: UUID) -> ProviderConfig:
    res = await db.execute(select(ProviderConfig).where(ProviderConfig.id == provider_id))
    row = res.scalar_one_or_none()
    if row is None:
        raise NotFoundError("Provider configuration not found.")
    return row


async def create_provider(db: AsyncSession, payload: ProviderConfigCreate) -> ProviderConfig:
    aid = _require_account_id()
    if payload.provider_type == "openai_compatible" and not payload.base_url:
        raise ValidationError("base_url is required for OpenAI-compatible providers.")
    if payload.provider_type != "openai_compatible" and not payload.api_key:
        raise ValidationError("api_key is required for this provider.")

    if payload.is_default:
        await db.execute(update(ProviderConfig).values(is_default=False))

    encrypted_key = encrypt_secret(payload.api_key.strip(), aid) if payload.api_key else None
    preview = mask_secret(payload.api_key) if payload.api_key else None
    models = clean_model_ids(payload.models) or DEFAULT_MODELS_BY_PROVIDER.get(
        payload.provider_type, []
    )
    custom_models = clean_model_ids(payload.custom_models)
    enabled_models = clean_model_ids(payload.enabled_models)
    default_model = (payload.default_model or "").strip() or None

    row = ProviderConfig(
        account_id=aid,
        provider_type=payload.provider_type,
        label=payload.label.strip(),
        encrypted_api_key=encrypted_key,
        key_preview=preview,
        base_url=payload.base_url.strip().rstrip("/") if payload.base_url else None,
        models_json=models,
        custom_models_json=custom_models,
        enabled_models_json=enabled_models,
        default_model=default_model,
        is_default=payload.is_default,
        is_enabled=payload.is_enabled,
    )
    db.add(row)
    await db.flush()
    await db.refresh(row)
    return row


async def update_provider(
    db: AsyncSession, provider_id: UUID, payload: ProviderConfigUpdate
) -> ProviderConfig:
    aid = _require_account_id()
    row = await get_provider(db, provider_id)
    updates = payload.model_dump(exclude_unset=True)

    if updates.get("is_default"):
        await db.execute(
            update(ProviderConfig).where(ProviderConfig.id != provider_id).values(is_default=False)
        )

    if "api_key" in updates:
        raw_key = (updates.pop("api_key") or "").strip()
        if raw_key:
            row.encrypted_api_key = encrypt_secret(raw_key, aid)
            row.key_preview = mask_secret(raw_key)
    if "label" in updates and updates["label"] is not None:
        updates["label"] = updates["label"].strip()
    if "models" in updates:
        row.models_json = clean_model_ids(updates.pop("models") or [])
    if "custom_models" in updates:
        row.custom_models_json = clean_model_ids(updates.pop("custom_models") or [])
    if "enabled_models" in updates:
        raw_enabled = updates.pop("enabled_models")
        row.enabled_models_json = clean_model_ids(raw_enabled)
    if "model_display_names" in updates:
        raw_names = updates.pop("model_display_names") or {}
        row.model_display_names_json = {
            str(k).strip(): str(v).strip()
            for k, v in raw_names.items()
            if str(k).strip() and str(v).strip()
        }
    if "default_model" in updates:
        row.default_model = (updates.pop("default_model") or "").strip() or None
    if "base_url" in updates:
        raw_url = updates.pop("base_url")
        row.base_url = raw_url.strip().rstrip("/") or None if raw_url is not None else None

    for k, v in updates.items():
        setattr(row, k, v)

    await db.flush()
    await db.refresh(row)
    return row


async def delete_provider(db: AsyncSession, provider_id: UUID) -> None:
    row = await get_provider(db, provider_id)
    await db.delete(row)
    await db.flush()


async def discover_provider_models(db: AsyncSession, provider_id: UUID) -> DiscoveredModelsResponse:
    aid = _require_account_id()
    row = await get_provider(db, provider_id)
    api_key = decrypt_secret(row.encrypted_api_key, aid) if row.encrypted_api_key else ""

    discovered: list[str] = []
    display_names: dict[str, str] = {}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            if row.provider_type in {"openai", "openai_compatible"}:
                base = row.base_url or "https://api.openai.com/v1"
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                resp = await client.get(f"{base}/models", headers=headers)
                if resp.status_code == 200:
                    data = resp.json()
                    items = [
                        m for m in data.get("data", []) if isinstance(m, dict) and m.get("id")
                    ]
                    discovered = sorted({str(m["id"]) for m in items})[:100]
                    for m in items:
                        mid = str(m["id"])
                        raw_name = str(m.get("name") or m.get("display_name") or "").strip()
                        if raw_name and raw_name != mid and mid in discovered:
                            display_names[mid] = raw_name
            elif row.provider_type == "mistral":
                resp = await client.get(
                    "https://api.mistral.ai/v1/models",
                    headers={"Authorization": f"Bearer {api_key}"},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    items = [
                        m for m in data.get("data", []) if isinstance(m, dict) and m.get("id")
                    ]
                    discovered = sorted({str(m["id"]) for m in items})[:100]
                    for m in items:
                        mid = str(m["id"])
                        raw_name = str(m.get("name") or "").strip()
                        if raw_name and raw_name != mid and mid in discovered:
                            display_names[mid] = raw_name
            elif row.provider_type == "google":
                resp = await client.get(
                    "https://generativelanguage.googleapis.com/v1beta/models",
                    params={"key": api_key},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    items = [
                        m
                        for m in data.get("models", [])
                        if isinstance(m, dict)
                        and m.get("name")
                        and "generateContent" in m.get("supportedGenerationMethods", [])
                    ]
                    discovered = sorted(
                        {str(m["name"]).replace("models/", "") for m in items}
                    )[:100]
                    for m in items:
                        mid = str(m["name"]).replace("models/", "")
                        raw_name = str(m.get("displayName") or "").strip()
                        if raw_name and raw_name != mid and mid in discovered:
                            display_names[mid] = raw_name
            elif row.provider_type == "anthropic":
                resp = await client.get(
                    "https://api.anthropic.com/v1/models",
                    headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    items = [
                        m for m in data.get("data", []) if isinstance(m, dict) and m.get("id")
                    ]
                    discovered = sorted({str(m["id"]) for m in items})[:100]
                    for m in items:
                        mid = str(m["id"])
                        raw_name = str(m.get("display_name") or "").strip()
                        if raw_name and raw_name != mid and mid in discovered:
                            display_names[mid] = raw_name
    except httpx.HTTPError:
        discovered = []

    if discovered:
        row.models_json = discovered
        if display_names:
            merged = dict(row.model_display_names_json or {})
            merged.update(display_names)
            row.model_display_names_json = merged
        await db.flush()
        return DiscoveredModelsResponse(
            models=discovered,
            display_names=dict(row.model_display_names_json or {}),
            source="live_api",
        )

    fallback = row.models_json or DEFAULT_MODELS_BY_PROVIDER.get(row.provider_type, [])
    return DiscoveredModelsResponse(
        models=list(fallback),
        display_names=dict(row.model_display_names_json or {}),
        source="fallback_catalog",
    )


async def get_or_create_tool_settings(db: AsyncSession) -> AccountToolSettings:
    aid = _require_account_id()
    res = await db.execute(select(AccountToolSettings))
    row = res.scalar_one_or_none()
    if row is None:
        row = AccountToolSettings(account_id=aid, search_provider="duckduckgo")
        db.add(row)
        await db.flush()
        await db.refresh(row)
    return row


async def update_tool_settings(
    db: AsyncSession, payload: ToolSettingsUpdate
) -> AccountToolSettings:
    aid = _require_account_id()
    row = await get_or_create_tool_settings(db)
    data = payload.model_dump(exclude_unset=True)

    if data.pop("clear_search_api_key", False):
        row.encrypted_search_api_key = None
        row.search_key_preview = None
    elif "search_api_key" in data:
        key = data.pop("search_api_key")
        if key:
            row.encrypted_search_api_key = encrypt_secret(key.strip(), aid)
            row.search_key_preview = mask_secret(key)
    else:
        data.pop("search_api_key", None)

    if data.pop("clear_pro_extractor", False):
        row.pro_extractor_provider = None
        row.encrypted_extractor_api_key = None
        row.extractor_key_preview = None
        data.pop("pro_extractor_provider", None)
        data.pop("extractor_api_key", None)
    elif "extractor_api_key" in data:
        ext_key = data.pop("extractor_api_key")
        if ext_key:
            row.encrypted_extractor_api_key = encrypt_secret(ext_key.strip(), aid)
            row.extractor_key_preview = mask_secret(ext_key)

    for k, v in data.items():
        setattr(row, k, v)

    await db.flush()
    await db.refresh(row)
    return row

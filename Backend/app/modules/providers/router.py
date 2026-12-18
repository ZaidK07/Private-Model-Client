from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.providers import service
from app.modules.providers.schemas import (
    DiscoveredModelsResponse,
    ProviderConfigCreate,
    ProviderConfigRead,
    ProviderConfigUpdate,
    ToolSettingsRead,
    ToolSettingsUpdate,
)

router = APIRouter(prefix="/providers", tags=["providers"])


@router.get("", response_model=list[ProviderConfigRead])
async def list_provider_configs(
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[ProviderConfigRead]:
    rows = await service.list_providers(db)
    return [ProviderConfigRead.from_orm_row(r) for r in rows]


@router.post("", response_model=ProviderConfigRead, status_code=status.HTTP_201_CREATED)
async def create_provider_config(
    payload: ProviderConfigCreate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ProviderConfigRead:
    row = await service.create_provider(db, payload)
    return ProviderConfigRead.from_orm_row(row)


@router.get("/tool-settings", response_model=ToolSettingsRead)
async def get_tool_settings(
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ToolSettingsRead:
    row = await service.get_or_create_tool_settings(db)
    return ToolSettingsRead.from_orm_row(row)


@router.put("/tool-settings", response_model=ToolSettingsRead)
async def put_tool_settings(
    payload: ToolSettingsUpdate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ToolSettingsRead:
    row = await service.update_tool_settings(db, payload)
    return ToolSettingsRead.from_orm_row(row)


@router.patch("/{provider_id}", response_model=ProviderConfigRead)
async def update_provider_config(
    provider_id: UUID,
    payload: ProviderConfigUpdate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ProviderConfigRead:
    row = await service.update_provider(db, provider_id, payload)
    return ProviderConfigRead.from_orm_row(row)


@router.delete("/{provider_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_provider_config(
    provider_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_provider(db, provider_id)


@router.post("/{provider_id}/discover-models", response_model=DiscoveredModelsResponse)
async def discover_models(
    provider_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> DiscoveredModelsResponse:
    return await service.discover_provider_models(db, provider_id)

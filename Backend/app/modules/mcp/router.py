from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.mcp import service
from app.modules.mcp.schemas import McpServerCreate, McpServerRead, McpServerUpdate

router = APIRouter(prefix="/mcp", tags=["mcp"])


@router.get("", response_model=list[McpServerRead])
async def list_servers(
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[McpServerRead]:
    return [McpServerRead.from_orm_row(r) for r in await service.list_mcp_servers(db)]


@router.post("", response_model=McpServerRead, status_code=status.HTTP_201_CREATED)
async def create_server(
    payload: McpServerCreate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> McpServerRead:
    return McpServerRead.from_orm_row(await service.create_mcp_server(db, payload))


@router.patch("/{server_id}", response_model=McpServerRead)
async def update_server(
    server_id: UUID,
    payload: McpServerUpdate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> McpServerRead:
    return McpServerRead.from_orm_row(await service.update_mcp_server(db, server_id, payload))


@router.post("/{server_id}/discover", response_model=McpServerRead)
async def discover_server_tools(
    server_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> McpServerRead:
    return McpServerRead.from_orm_row(await service.discover_mcp_tools(db, server_id))


@router.delete("/{server_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_server(
    server_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_mcp_server(db, server_id)

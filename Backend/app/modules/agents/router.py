from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.agents import service
from app.modules.agents.schemas import AgentCreate, AgentRead, AgentUpdate
from app.modules.auth.dependencies import get_current_account

router = APIRouter(prefix="/agents", tags=["agents"])


@router.get("", response_model=list[AgentRead])
async def list_agents(
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[AgentRead]:
    return [AgentRead.from_orm_row(r) for r in await service.list_agents(db)]


@router.post("", response_model=AgentRead, status_code=status.HTTP_201_CREATED)
async def create_agent(
    payload: AgentCreate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> AgentRead:
    return AgentRead.from_orm_row(await service.create_agent(db, payload))


@router.get("/{agent_id}", response_model=AgentRead)
async def get_agent(
    agent_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> AgentRead:
    return AgentRead.from_orm_row(await service.get_agent(db, agent_id))


@router.patch("/{agent_id}", response_model=AgentRead)
async def patch_agent(
    agent_id: UUID,
    payload: AgentUpdate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> AgentRead:
    return AgentRead.from_orm_row(await service.update_agent(db, agent_id, payload))


@router.delete("/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_agent(
    agent_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_agent(db, agent_id)

from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.memory import service
from app.modules.memory.schemas import MemoryRead, MemoryUpdate

router = APIRouter(prefix="/memory", tags=["memory"])


@router.get("", response_model=MemoryRead)
async def get_memory(
    agent_id: UUID | None = Query(default=None),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> MemoryRead:
    row = await service.get_or_create_memory(db, agent_id=agent_id)
    return MemoryRead.model_validate(row)


@router.put("", response_model=MemoryRead)
async def put_memory(
    payload: MemoryUpdate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> MemoryRead:
    row = await service.update_memory_markdown(
        db, content_md=payload.content_md, agent_id=payload.agent_id
    )
    return MemoryRead.model_validate(row)


@router.post("/distill/{chat_id}", response_model=MemoryRead)
async def distill_chat(
    chat_id: UUID,
    current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> MemoryRead:
    mem = await service.distill_chat_into_memory(db, account_id=current_account.id, chat_id=chat_id)
    if mem is None:
        mem = await service.get_or_create_memory(db)
    return MemoryRead.model_validate(mem)

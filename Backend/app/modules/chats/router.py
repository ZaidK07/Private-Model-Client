from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.chats import service
from app.modules.chats.schemas import (
    BranchSwitchRequest,
    ChatCreate,
    ChatDetailRead,
    ChatRead,
    ChatStreamRequest,
    ChatUpdate,
    ToolApprovalDecisionRequest,
    ToolInfoRead,
)
from app.tools.registry import BUILTIN_TOOL_CATALOG

router = APIRouter(prefix="/chats", tags=["chats"])


@router.get("", response_model=list[ChatRead])
async def list_chats(
    q: str | None = Query(default=None),
    include_archived: bool = Query(default=False),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list:
    return await service.list_chats(db, q=q, include_archived=include_archived)


@router.post("", response_model=ChatRead, status_code=status.HTTP_201_CREATED)
async def create_chat(
    payload: ChatCreate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ChatRead:
    row = await service.create_chat(db, payload)
    return ChatRead.model_validate(row)


@router.get("/tools/catalog", response_model=list[ToolInfoRead])
async def get_tools_catalog(
    _current_account: Account = Depends(get_current_account),
) -> list[ToolInfoRead]:
    return [
        ToolInfoRead(
            name=t.name,
            category=t.category,
            description=t.description,
            requires_approval=t.requires_approval,
        )
        for t in BUILTIN_TOOL_CATALOG
    ]


@router.get("/{chat_id}", response_model=ChatDetailRead)
async def get_chat_detail(
    chat_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ChatDetailRead:
    return await service.get_chat_detail(db, chat_id)


@router.patch("/{chat_id}", response_model=ChatRead)
async def patch_chat(
    chat_id: UUID,
    payload: ChatUpdate,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ChatRead:
    row = await service.update_chat(db, chat_id, payload)
    return ChatRead.model_validate(row)


@router.delete("/{chat_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_chat(
    chat_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_chat(db, chat_id)


@router.post("/{chat_id}/branch", response_model=ChatDetailRead)
async def switch_branch(
    chat_id: UUID,
    payload: BranchSwitchRequest,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> ChatDetailRead:
    return await service.switch_chat_branch(db, chat_id, payload.message_id)


@router.post("/{chat_id}/messages/stream")
async def stream_message(
    chat_id: UUID,
    payload: ChatStreamRequest,
    current_account: Account = Depends(get_current_account),
) -> StreamingResponse:
    return StreamingResponse(
        service.stream_chat_turn(account=current_account, chat_id=chat_id, payload=payload),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/{chat_id}/approvals/{approval_id}")
async def resolve_tool_approval(
    chat_id: UUID,
    approval_id: UUID,
    payload: ToolApprovalDecisionRequest,
    current_account: Account = Depends(get_current_account),
) -> StreamingResponse:
    return StreamingResponse(
        service.stream_tool_approval_resume(
            account=current_account,
            chat_id=chat_id,
            approval_id=approval_id,
            approved=payload.approved,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )

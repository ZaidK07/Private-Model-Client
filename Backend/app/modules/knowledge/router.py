from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.knowledge import service
from app.modules.knowledge.schemas import (
    KnowledgeDocumentRead,
    KnowledgeSearchHit,
    KnowledgeSearchRequest,
)

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


@router.get("", response_model=list[KnowledgeDocumentRead])
async def list_documents(
    agent_id: UUID | None = Query(default=None),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[KnowledgeDocumentRead]:
    rows = await service.list_knowledge_documents(db, agent_id=agent_id)
    return [KnowledgeDocumentRead.model_validate(r) for r in rows]


@router.post("/upload", response_model=KnowledgeDocumentRead, status_code=status.HTTP_201_CREATED)
async def upload_knowledge_document(
    file: UploadFile = File(...),
    agent_id: UUID | None = Query(default=None),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeDocumentRead:
    data = await file.read()
    row = await service.ingest_knowledge_file(
        db,
        filename=file.filename or "document.txt",
        content_type=file.content_type or "application/octet-stream",
        data=data,
        agent_id=agent_id,
    )
    return KnowledgeDocumentRead.model_validate(row)


@router.post("/search", response_model=list[KnowledgeSearchHit])
async def search_knowledge(
    payload: KnowledgeSearchRequest,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[KnowledgeSearchHit]:
    return await service.hybrid_search_knowledge(
        db, query=payload.query, agent_id=payload.agent_id, top_k=payload.top_k
    )


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_knowledge_document(
    doc_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_knowledge_document(db, doc_id)

from typing import Any
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.chats.models import Chat, Message
from app.modules.knowledge import service as knowledge_service
from app.modules.memory import service as memory_service
from app.tools import ToolRuntimeContext


async def read_living_memory(
    ctx: ToolRuntimeContext, *, include_agent_memory: bool = True
) -> dict[str, Any]:
    """Read the user's living Markdown memory (and agent memory if active)."""
    primary = await memory_service.get_or_create_memory(ctx.db, agent_id=None)
    result: dict[str, Any] = {
        "primary_memory_md": primary.content_md,
        "version": primary.version,
    }
    if include_agent_memory and ctx.agent_id is not None:
        agent_mem = await memory_service.get_or_create_memory(ctx.db, agent_id=ctx.agent_id)
        result["agent_memory_md"] = agent_mem.content_md
    return result


async def append_living_memory(
    ctx: ToolRuntimeContext,
    *,
    section: str,
    fact: str,
) -> dict[str, Any]:
    """Save a durable fact or preference into the user's living Markdown memory with citation."""
    mem = await memory_service.get_or_create_memory(ctx.db, agent_id=None)
    citation = f" [chat:{ctx.chat_id}]" if ctx.chat_id else ""
    line = f"- {fact.strip()}{citation}"
    heading = f"## {section.strip()}"
    content = mem.content_md.rstrip()
    if heading in content:
        content = content.replace(heading, f"{heading}\n{line}", 1)
    else:
        content = f"{content}\n\n{heading}\n{line}"
    updated = await memory_service.update_memory_markdown(ctx.db, content_md=content, agent_id=None)
    return {"status": "ok", "version": updated.version, "added": line}


async def search_past_chats(db: AsyncSession, *, query: str, limit: int = 8) -> dict[str, Any]:
    """Search across the user's past chat titles and message transcripts."""
    pattern = f"%{query.strip()}%"
    msg_stmt = (
        select(Message, Chat.title)
        .join(Chat, Message.chat_id == Chat.id)
        .where(or_(Message.content.ilike(pattern), Chat.title.ilike(pattern)))
        .order_by(Message.created_at.desc())
        .limit(max(1, min(limit, 20)))
    )
    rows = (await db.execute(msg_stmt)).all()
    hits = [
        {
            "chat_id": str(msg.chat_id),
            "chat_title": title,
            "message_id": str(msg.id),
            "role": msg.role,
            "excerpt": msg.content[:500],
            "created_at": msg.created_at.isoformat(),
        }
        for msg, title in rows
    ]
    return {"query": query, "results": hits}


async def read_chat_excerpt(
    db: AsyncSession,
    *,
    chat_id: str,
    offset: int = 0,
    limit: int = 20,
) -> dict[str, Any]:
    """Retrieve exact messages from a cited past chat ID."""
    try:
        cid = UUID(chat_id.strip())
    except ValueError:
        return {"status": "error", "detail": "Invalid chat_id UUID."}

    chat_res = await db.execute(select(Chat).where(Chat.id == cid))
    chat = chat_res.scalar_one_or_none()
    if chat is None:
        return {"status": "not_found", "chat_id": chat_id}

    msg_res = await db.execute(
        select(Message)
        .where(Message.chat_id == cid)
        .order_by(Message.created_at.asc())
        .offset(max(0, offset))
        .limit(max(1, min(limit, 50)))
    )
    msgs = list(msg_res.scalars().all())
    return {
        "status": "ok",
        "chat_id": str(chat.id),
        "title": chat.title,
        "offset": offset,
        "messages": [
            {
                "id": str(m.id),
                "role": m.role,
                "content": m.content[:4000],
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ],
    }


async def search_knowledge_base(
    ctx: ToolRuntimeContext, *, query: str, top_k: int = 6
) -> dict[str, Any]:
    """Search uploaded Agent/account Knowledge Base documents using hybrid pgvector + FTS."""
    hits = await knowledge_service.hybrid_search_knowledge(
        ctx.db, query=query, agent_id=ctx.agent_id, top_k=max(1, min(top_k, 12))
    )
    return {
        "query": query,
        "hits": [
            {
                "document_title": h.document_title,
                "chunk_index": h.chunk_index,
                "score": h.score,
                "content": h.content,
            }
            for h in hits
        ],
    }

import time
from uuid import UUID

from langchain_core.messages import HumanMessage
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import async_session_factory
from app.common.llm import build_chat_model
from app.common.tenant import bind_tenant_context, current_account_id, set_postgres_rls_context
from app.modules.chats.models import Chat, Message
from app.modules.memory.models import AccountMemory
from app.modules.providers.models import ProviderConfig
from app.modules.providers.service import get_or_create_tool_settings
from app.modules.usage.service import record_usage_event

DEFAULT_MEMORY_TEMPLATE = """# PMC Living Memory

## User Profile & Context
- (Facts about the user, role, tech stack, and goals will be captured here.)

## Preferences & Style
- (Communication preferences, formatting, and recurring workflows.)

## Ongoing Projects & Key Decisions
- (Important project decisions with citations like `[chat:<id> | "Title" | YYYY-MM-DD]`.)
"""


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    return aid


async def get_or_create_memory(db: AsyncSession, *, agent_id: UUID | None = None) -> AccountMemory:
    aid = _require_account_id()
    stmt = select(AccountMemory)
    if agent_id is None:
        stmt = stmt.where(AccountMemory.agent_id.is_(None))
    else:
        stmt = stmt.where(AccountMemory.agent_id == agent_id)
    res = await db.execute(stmt)
    row = res.scalar_one_or_none()
    if row is None:
        row = AccountMemory(
            account_id=aid,
            agent_id=agent_id,
            content_md=DEFAULT_MEMORY_TEMPLATE if agent_id is None else "# Agent Memory\n",
            version=1,
        )
        db.add(row)
        await db.flush()
        await db.refresh(row)
    return row


async def update_memory_markdown(
    db: AsyncSession, *, content_md: str, agent_id: UUID | None = None
) -> AccountMemory:
    row = await get_or_create_memory(db, agent_id=agent_id)
    row.content_md = content_md
    row.version += 1
    await db.flush()
    await db.refresh(row)
    return row


async def distill_chat_into_memory(
    db: AsyncSession,
    *,
    account_id: UUID,
    chat_id: UUID,
    fallback_provider: ProviderConfig | None = None,
    fallback_model_id: str | None = None,
) -> AccountMemory | None:
    """Distill durable facts from a chat into living Markdown memory with citations."""
    chat_res = await db.execute(select(Chat).where(Chat.id == chat_id))
    chat = chat_res.scalar_one_or_none()
    if chat is None:
        return None

    msg_res = await db.execute(
        select(Message)
        .where(Message.chat_id == chat_id)
        .order_by(Message.created_at.desc())
        .limit(12)
    )
    recent = list(reversed(msg_res.scalars().all()))
    if len(recent) < 2:
        return None

    tool_settings = await get_or_create_tool_settings(db)
    provider = fallback_provider
    model_id = fallback_model_id
    if tool_settings.title_provider_id and tool_settings.title_model:
        p_res = await db.execute(
            select(ProviderConfig).where(ProviderConfig.id == tool_settings.title_provider_id)
        )
        configured = p_res.scalar_one_or_none()
        if configured is not None and configured.is_enabled:
            provider = configured
            model_id = tool_settings.title_model

    if provider is None or not model_id:
        p_res = await db.execute(
            select(ProviderConfig)
            .where(ProviderConfig.is_enabled.is_(True))
            .order_by(ProviderConfig.is_default.desc())
        )
        provider = p_res.scalars().first()
        if provider is None or not provider.models_json:
            return None
        model_id = provider.models_json[0]

    mem = await get_or_create_memory(db, agent_id=None)
    date_str = chat.updated_at.strftime("%Y-%m-%d")
    citation = f'[chat:{chat.id} | "{chat.title}" | {date_str}]'
    transcript = "\n".join(f"{m.role.upper()}: {m.content[:800]}" for m in recent)

    prompt = (
        "You maintain a clean, concise, structured Markdown memory document for a user.\n"
        "Update the existing memory ONLY with durable facts, user preferences, ongoing projects, "
        "or key decisions learned from the conversation snippet below.\n"
        "Preserve existing valid facts. Keep it concise and organized under Markdown headings.\n"
        f"Whenever you add or update a fact from this chat, append the citation `{citation}`.\n"
        "If nothing durable was learned, return the existing memory unchanged.\n"
        "Return ONLY the updated Markdown document (no code fences).\n\n"
        f"--- EXISTING MEMORY ---\n{mem.content_md}\n\n"
        f"--- RECENT CONVERSATION ({citation}) ---\n{transcript}"
    )

    llm = build_chat_model(
        provider,
        account_id=account_id,
        model_id=model_id,
        temperature=0.1,
        max_tokens=1500,
        streaming=False,
    )
    t0 = time.monotonic()
    resp = await llm.ainvoke([HumanMessage(content=prompt)])
    latency_ms = int((time.monotonic() - t0) * 1000)
    updated_md = (resp.content if isinstance(resp.content, str) else str(resp.content)).strip()
    if updated_md:
        mem.content_md = updated_md
        mem.version += 1
        mem.last_distilled_chat_id = chat_id
        await db.flush()

    usage = getattr(resp, "usage_metadata", None) or {}
    await record_usage_event(
        db,
        provider_type=provider.provider_type,
        model_id=model_id,
        call_type="memory",
        input_tokens=int(usage.get("input_tokens", 0)),
        output_tokens=int(usage.get("output_tokens", 0)),
        latency_ms=latency_ms,
        chat_id=chat_id,
        agent_id=chat.agent_id,
    )
    return mem


async def distill_chat_background(
    account_id: UUID,
    chat_id: UUID,
) -> None:
    """Safe background task wrapper to consolidate memory after a chat turn."""
    try:
        async with async_session_factory() as db:
            with bind_tenant_context(account_id):
                await set_postgres_rls_context(db, account_id)
                await distill_chat_into_memory(db, account_id=account_id, chat_id=chat_id)
                await db.commit()
    except Exception:
        pass

import asyncio
import json
import logging
import time
from collections import OrderedDict, defaultdict
from collections.abc import AsyncIterator, Coroutine
from typing import Any
from uuid import UUID

import httpx
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage, ToolMessage
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.agent_runner import AgentRunResult, run_langgraph_agent_stream
from app.common.crypto import decrypt_secret
from app.common.db import async_session_factory
from app.common.exceptions import NotFoundError, ValidationError, format_provider_error_info
from app.common.llm import build_chat_model
from app.common.parsing import (
    bytes_to_data_url,
    extract_text_from_bytes,
    is_audio_content_type,
    is_image_content_type,
)
from app.common.s3 import s3_storage
from app.common.sse import format_sse
from app.common.tenant import bind_tenant_context, current_account_id, set_postgres_rls_context
from app.modules.accounts.models import Account
from app.modules.agents.models import Agent
from app.modules.agents.service import get_default_agent
from app.modules.chats.models import Chat, Message, ToolApproval
from app.modules.chats.schemas import (
    ChatCreate,
    ChatDetailRead,
    ChatRead,
    ChatStreamRequest,
    ChatUpdate,
    MessageRead,
)
from app.modules.files.models import StoredFile
from app.modules.mcp.models import McpServerConfig
from app.modules.memory.service import distill_chat_background, get_or_create_memory
from app.modules.providers.models import ProviderConfig
from app.modules.providers.schemas import resolve_active_models
from app.modules.providers.service import get_or_create_tool_settings
from app.modules.usage.service import record_usage_event
from app.tools import ToolRuntimeContext
from app.tools.mcp_bridge import build_mcp_tools
from app.tools.registry import BUILTIN_TOOL_CATALOG, build_builtin_tools

logger = logging.getLogger(__name__)

_BACKGROUND_TASKS: set[asyncio.Task[Any]] = set()
_ATTACHMENT_BYTES_CACHE: OrderedDict[tuple[UUID, str], bytes] = OrderedDict()
_ATTACHMENT_CACHE_MAX_ITEMS = 32
_ATTACHMENT_CACHE_MAX_TOTAL_BYTES = 16 * 1024 * 1024
_ATTACHMENT_CACHE_MAX_ITEM_BYTES = 4 * 1024 * 1024
_attachment_cache_bytes = 0


def _spawn_background_task(coro: Coroutine[Any, Any, Any]) -> None:
    """Launch a background task while retaining a strong reference until completion."""
    task = asyncio.create_task(coro)
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)


async def _download_attachment_bytes(account_id: UUID, s3_key: str) -> bytes:
    """Download attachment bytes from S3 with a small tenant-scoped LRU cache."""
    global _attachment_cache_bytes
    key = (account_id, s3_key)
    cached = _ATTACHMENT_BYTES_CACHE.get(key)
    if cached is not None:
        _ATTACHMENT_BYTES_CACHE.move_to_end(key)
        return cached

    raw = await s3_storage.download_bytes(s3_key)
    if len(raw) <= _ATTACHMENT_CACHE_MAX_ITEM_BYTES:
        while _ATTACHMENT_BYTES_CACHE and (
            len(_ATTACHMENT_BYTES_CACHE) >= _ATTACHMENT_CACHE_MAX_ITEMS
            or _attachment_cache_bytes + len(raw) > _ATTACHMENT_CACHE_MAX_TOTAL_BYTES
        ):
            _, evicted = _ATTACHMENT_BYTES_CACHE.popitem(last=False)
            _attachment_cache_bytes -= len(evicted)
        _ATTACHMENT_BYTES_CACHE[key] = raw
        _attachment_cache_bytes += len(raw)
    return raw


def _compute_sibling_ids(
    all_msgs: list[Message], parent_id: UUID | None, msg_id: UUID
) -> list[UUID]:
    siblings = [m.id for m in all_msgs if m.parent_id == parent_id]
    if msg_id not in siblings:
        siblings.append(msg_id)
    return siblings


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    return aid


def _to_message_read(msg: Message, sibling_ids: list[UUID]) -> MessageRead:
    return MessageRead(
        id=msg.id,
        chat_id=msg.chat_id,
        parent_id=msg.parent_id,
        role=msg.role,
        content=msg.content,
        reasoning_content=msg.reasoning_content,
        attachments=list(msg.attachments_json or []),
        tool_calls=list(msg.tool_calls_json or []),
        artifacts=list(msg.artifacts_json or []),
        provider_type=msg.provider_type,
        model_id=msg.model_id,
        input_tokens=msg.input_tokens,
        output_tokens=msg.output_tokens,
        latency_ms=msg.latency_ms,
        sibling_ids=sibling_ids,
        created_at=msg.created_at,
    )


async def list_chats(
    db: AsyncSession, *, q: str | None = None, include_archived: bool = False
) -> list[Chat]:
    stmt = select(Chat)
    if not include_archived:
        stmt = stmt.where(Chat.is_archived.is_(False))
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        msg_chat_ids = select(Message.chat_id).where(Message.content.ilike(pattern))
        stmt = stmt.where(or_(Chat.title.ilike(pattern), Chat.id.in_(msg_chat_ids)))
    stmt = stmt.order_by(Chat.is_pinned.desc(), Chat.updated_at.desc())
    res = await db.execute(stmt)
    return list(res.scalars().all())


async def create_chat(db: AsyncSession, payload: ChatCreate) -> Chat:
    aid = _require_account_id()
    agent_id = payload.agent_id
    provider_id = payload.provider_id
    model_id = payload.model_id

    if "agent_id" not in payload.model_fields_set and agent_id is None:
        default_agent = await get_default_agent(db)
        if default_agent is not None:
            agent_id = default_agent.id
            if provider_id is None:
                provider_id = default_agent.default_provider_id
            if model_id is None:
                model_id = default_agent.default_model_id

    chat = Chat(
        account_id=aid,
        title=(payload.title or "New Chat").strip() or "New Chat",
        agent_id=agent_id,
        provider_id=provider_id,
        model_id=model_id,
        system_prompt_override=payload.system_prompt_override,
    )
    db.add(chat)
    await db.flush()
    await db.refresh(chat)
    return chat


async def get_chat(db: AsyncSession, chat_id: UUID) -> Chat:
    res = await db.execute(select(Chat).where(Chat.id == chat_id))
    chat = res.scalar_one_or_none()
    if chat is None:
        raise NotFoundError("Chat not found.")
    return chat


async def update_chat(db: AsyncSession, chat_id: UUID, payload: ChatUpdate) -> Chat:
    chat = await get_chat(db, chat_id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(chat, k, v)
    await db.flush()
    await db.refresh(chat)
    return chat


async def delete_chat(db: AsyncSession, chat_id: UUID) -> None:
    chat = await get_chat(db, chat_id)
    await db.delete(chat)
    await db.flush()


async def get_chat_detail(db: AsyncSession, chat_id: UUID) -> ChatDetailRead:
    chat = await get_chat(db, chat_id)
    res = await db.execute(
        select(Message).where(Message.chat_id == chat_id).order_by(Message.created_at.asc())
    )
    all_msgs = list(res.scalars().all())
    by_id = {m.id: m for m in all_msgs}
    children_map: dict[UUID | None, list[Message]] = defaultdict(list)
    for m in all_msgs:
        children_map[m.parent_id].append(m)

    leaf_id = chat.active_leaf_id
    if leaf_id is None or leaf_id not in by_id:
        leaf_id = all_msgs[-1].id if all_msgs else None

    path: list[Message] = []
    seen: set[UUID] = set()
    cur = leaf_id
    while cur is not None and cur in by_id and cur not in seen:
        seen.add(cur)
        node = by_id[cur]
        path.append(node)
        cur = node.parent_id
    path.reverse()

    items = [_to_message_read(m, [s.id for s in children_map.get(m.parent_id, [])]) for m in path]
    return ChatDetailRead(chat=ChatRead.model_validate(chat), messages=items)


async def switch_chat_branch(
    db: AsyncSession, chat_id: UUID, target_message_id: UUID
) -> ChatDetailRead:
    chat = await get_chat(db, chat_id)
    res = await db.execute(
        select(Message).where(Message.chat_id == chat_id).order_by(Message.created_at.asc())
    )
    all_msgs = list(res.scalars().all())
    by_id = {m.id: m for m in all_msgs}
    if target_message_id not in by_id:
        raise NotFoundError("Target branch message not found.")

    children_map: dict[UUID | None, list[Message]] = defaultdict(list)
    for m in all_msgs:
        children_map[m.parent_id].append(m)

    cur_id = target_message_id
    while children_map.get(cur_id):
        cur_id = children_map[cur_id][-1].id

    chat.active_leaf_id = cur_id
    await db.flush()
    return await get_chat_detail(db, chat_id)


async def _resolve_provider_and_model(
    db: AsyncSession,
    *,
    provider_id: UUID | None,
    model_id: str | None,
) -> tuple[ProviderConfig, str]:
    provider: ProviderConfig | None = None
    if provider_id is not None:
        res = await db.execute(select(ProviderConfig).where(ProviderConfig.id == provider_id))
        provider = res.scalar_one_or_none()
    if provider is None:
        res = await db.execute(
            select(ProviderConfig)
            .where(ProviderConfig.is_enabled.is_(True))
            .order_by(ProviderConfig.is_default.desc(), ProviderConfig.created_at.asc())
        )
        provider = res.scalars().first()
    if provider is None:
        raise ValidationError(
            "No enabled model provider found. Please configure a provider in Settings."
        )

    chosen_model = (model_id or "").strip()
    if not chosen_model:
        active = resolve_active_models(
            provider.models_json,
            getattr(provider, "custom_models_json", None),
            getattr(provider, "enabled_models_json", None),
            getattr(provider, "default_model", None),
        )
        if not active:
            raise ValidationError(
                f"Provider '{provider.label}' has no enabled models. "
                "Enable, sync, or add a model ID."
            )
        chosen_model = active[0]
    return provider, chosen_model


async def _transcribe_audio_fallback(
    db: AsyncSession, account_id: UUID, filename: str, data: bytes, content_type: str
) -> str | None:
    res = await db.execute(
        select(ProviderConfig).where(
            ProviderConfig.provider_type.in_(["openai", "openai_compatible"]),
            ProviderConfig.is_enabled.is_(True),
        )
    )
    prov = res.scalars().first()
    if prov is None or not prov.encrypted_api_key:
        return None
    api_key = decrypt_secret(prov.encrypted_api_key, account_id)
    base = prov.base_url or "https://api.openai.com/v1"
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(
                f"{base}/audio/transcriptions",
                headers={"Authorization": f"Bearer {api_key}"},
                files={"file": (filename, data, content_type or "audio/mpeg")},
                data={"model": "whisper-1"},
            )
            if resp.status_code == 200:
                return str(resp.json().get("text") or "").strip() or None
    except httpx.HTTPError:
        return None
    return None


async def _build_human_message(
    db: AsyncSession,
    *,
    account_id: UUID,
    provider_type: str,
    text: str,
    attachments: list[dict[str, Any]],
    files_by_id: dict[UUID, StoredFile] | None = None,
) -> HumanMessage:
    if not attachments:
        return HumanMessage(content=text)

    blocks: list[dict[str, Any]] = []
    text_sections: list[str] = [text] if text else []

    for att in attachments:
        file_id = UUID(str(att["file_id"]))
        f = files_by_id.get(file_id) if files_by_id is not None else None
        if f is None and files_by_id is None:
            res = await db.execute(select(StoredFile).where(StoredFile.id == file_id))
            f = res.scalar_one_or_none()
        if f is None:
            continue

        if is_image_content_type(f.content_type, f.filename):
            try:
                raw = await _download_attachment_bytes(account_id, f.s3_key)
                blocks.append(
                    {
                        "type": "image_url",
                        "image_url": {"url": bytes_to_data_url(raw, f.content_type)},
                    }
                )
            except Exception:
                text_sections.append(f"[Attached image: {f.filename} (unavailable)]")
        elif is_audio_content_type(f.content_type, f.filename):
            try:
                raw = await _download_attachment_bytes(account_id, f.s3_key)
                if provider_type == "google":
                    import base64

                    blocks.append(
                        {
                            "type": "media",
                            "mime_type": f.content_type or "audio/mpeg",
                            "data": base64.b64encode(raw).decode("ascii"),
                        }
                    )
                else:
                    transcript = await _transcribe_audio_fallback(
                        db, account_id, f.filename, raw, f.content_type
                    )
                    if transcript:
                        text_sections.append(f"### Audio Transcript ({f.filename})\n{transcript}")
                    else:
                        text_sections.append(
                            f"[Audio attached: {f.filename} — configure an OpenAI provider "
                            "or switch to Gemini for audio transcription]"
                        )
            except Exception:
                text_sections.append(f"[Attached audio: {f.filename}]")
        else:
            extracted = f.extracted_text
            if extracted is None:
                try:
                    raw = await _download_attachment_bytes(account_id, f.s3_key)
                    extracted = extract_text_from_bytes(
                        raw, filename=f.filename, content_type=f.content_type
                    )
                except Exception:
                    extracted = None
            if extracted:
                text_sections.append(f"### Attached File: {f.filename}\n{extracted}")
            else:
                text_sections.append(f"[Attached file: {f.filename} ({f.content_type})]")

    combined_text = "\n\n".join(s for s in text_sections if s)
    if blocks:
        content: list[dict[str, Any]] = [{"type": "text", "text": combined_text or "See attached."}]
        content.extend(blocks)
        return HumanMessage(content=content)
    return HumanMessage(content=combined_text)


def _extract_chunk_parts(chunk: Any) -> tuple[str, str]:
    """Kept as clean helper for direct unit tests and adapter reuse."""
    from app.common.agent_runner import _extract_chunk_parts as runner_extract

    return runner_extract(chunk)


async def _maybe_generate_title(
    *,
    account_id: UUID,
    chat_id: UUID,
    provider: ProviderConfig,
    model_id: str,
    user_text: str,
    assistant_text: str,
) -> str | None:
    if not user_text.strip():
        return None
    try:
        async with async_session_factory() as db:
            with bind_tenant_context(account_id):
                await set_postgres_rls_context(db, account_id)
                llm = build_chat_model(
                    provider,
                    account_id=account_id,
                    model_id=model_id,
                    temperature=0.2,
                    max_tokens=32,
                    streaming=False,
                )
                prompt = (
                    "Generate a concise 3 to 6 word title for this conversation. "
                    "Return ONLY the title without quotes or trailing punctuation.\n\n"
                    f"User: {user_text[:500]}\nAssistant: {assistant_text[:500]}"
                )
                t0 = time.monotonic()
                resp = await llm.ainvoke([HumanMessage(content=prompt)])
                latency_ms = int((time.monotonic() - t0) * 1000)
                raw_title = (
                    (resp.content if isinstance(resp.content, str) else str(resp.content))
                    .strip()
                    .strip("\"'.")[:120]
                )
                if not raw_title:
                    return None

                chat = await get_chat(db, chat_id)
                chat.title = raw_title
                usage = getattr(resp, "usage_metadata", None) or {}
                await record_usage_event(
                    db,
                    provider_type=provider.provider_type,
                    model_id=model_id,
                    call_type="title",
                    input_tokens=int(usage.get("input_tokens", 0)),
                    output_tokens=int(usage.get("output_tokens", 0)),
                    latency_ms=latency_ms,
                    chat_id=chat_id,
                )
                await db.commit()
                return raw_title
    except Exception:
        return None


async def _assemble_tools_and_system(
    db: AsyncSession,
    *,
    account: Account,
    chat: Chat,
    tool_ctx: ToolRuntimeContext,
    agent: Agent | None = None,
) -> tuple[list[BaseMessage], list[Any], set[str]]:
    sys_parts: list[str] = [
        "You are PMC (Private Model Client), a helpful and accurate AI assistant. "
        "When you use tools, cite URLs or file outputs accurately "
        "and never fabricate retrieved facts."
    ]
    if account.profile_bio:
        sys_parts.append(f"User Profile:\n{account.profile_bio}")
    if account.global_instructions:
        sys_parts.append(f"Global Instructions:\n{account.global_instructions}")
    if agent and agent.system_prompt:
        sys_parts.append(f"Agent Persona ({agent.name}):\n{agent.system_prompt}")
    if chat.system_prompt_override:
        sys_parts.append(f"Chat Instructions:\n{chat.system_prompt_override}")

    # Inject Living Markdown Memory when enabled
    if agent is None or agent.memory_enabled:
        mem = await get_or_create_memory(db, agent_id=None)
        if mem.content_md.strip():
            sys_parts.append(
                "Living User Memory (contains `[chat:<uuid> | ...]` citations; "
                "call `read_chat_excerpt` or `search_past_chats` whenever deeper prior context "
                "is helpful):\n" + mem.content_md[:8000]
            )
        if agent is not None:
            agent_mem = await get_or_create_memory(db, agent_id=agent.id)
            if agent_mem.content_md.strip():
                sys_parts.append(f"Agent Notes:\n{agent_mem.content_md[:4000]}")

    enabled_names = (
        set(agent.enabled_tools_json)
        if agent is not None and agent.enabled_tools_json is not None
        else None
    )
    tools = build_builtin_tools(tool_ctx, enabled_names=enabled_names)
    requires_approval = {t.name for t in BUILTIN_TOOL_CATALOG if t.requires_approval}

    # Attach MCP tools configured by the user (filtered by Agent if specified)
    mcp_stmt = select(McpServerConfig).where(McpServerConfig.is_enabled.is_(True))
    if agent is not None and agent.enabled_mcp_ids_json:
        mcp_ids = [UUID(x) for x in agent.enabled_mcp_ids_json]
        mcp_stmt = mcp_stmt.where(McpServerConfig.id.in_(mcp_ids))
    elif agent is not None and agent.enabled_mcp_ids_json == []:
        mcp_stmt = mcp_stmt.where(McpServerConfig.id.is_(None))
    mcp_servers = list((await db.execute(mcp_stmt)).scalars().all())
    mcp_tools, mcp_approvals = build_mcp_tools(tool_ctx, mcp_servers)
    tools.extend(mcp_tools)
    requires_approval.update(mcp_approvals)

    return [SystemMessage(content="\n\n".join(sys_parts))], tools, requires_approval


async def stream_chat_turn(
    *,
    account: Account,
    chat_id: UUID,
    payload: ChatStreamRequest,
) -> AsyncIterator[str]:
    """Stream a LangGraph tool-capable assistant turn over SSE."""
    account_id = account.id
    t_start = time.monotonic()

    try:
        async with async_session_factory() as db:
            with bind_tenant_context(account_id):
                await set_postgres_rls_context(db, account_id)
                chat = await get_chat(db, chat_id)
                if payload.agent_id is not None:
                    chat.agent_id = payload.agent_id

                agent: Agent | None = None
                if chat.agent_id is not None:
                    a_res = await db.execute(select(Agent).where(Agent.id == chat.agent_id))
                    agent = a_res.scalar_one_or_none()

                chosen_provider_id = (
                    payload.provider_id
                    or chat.provider_id
                    or (agent.default_provider_id if agent else None)
                )
                chosen_model_id = (
                    payload.model_id or chat.model_id or (agent.default_model_id if agent else None)
                )
                provider, model_id = await _resolve_provider_and_model(
                    db, provider_id=chosen_provider_id, model_id=chosen_model_id
                )
                if payload.provider_id:
                    chat.provider_id = payload.provider_id
                if payload.model_id:
                    chat.model_id = payload.model_id

                msg_res = await db.execute(
                    select(Message)
                    .where(Message.chat_id == chat_id)
                    .order_by(Message.created_at.asc())
                )
                all_msgs = list(msg_res.scalars().all())
                by_id = {m.id: m for m in all_msgs}
                is_first_turn = len(all_msgs) == 0

                # Batch-load every StoredFile referenced by existing messages or new attachments
                referenced_file_ids: set[UUID] = set(payload.attachment_file_ids)
                for m in all_msgs:
                    for att in m.attachments_json or []:
                        if att.get("file_id"):
                            try:
                                referenced_file_ids.add(UUID(str(att["file_id"])))
                            except ValueError:
                                pass
                files_by_id: dict[UUID, StoredFile] = {}
                if referenced_file_ids:
                    f_res = await db.execute(
                        select(StoredFile).where(StoredFile.id.in_(referenced_file_ids))
                    )
                    files_by_id = {row.id: row for row in f_res.scalars().all()}

                created_user_msg = False
                if payload.regenerate_from_message_id is not None:
                    target = by_id.get(payload.regenerate_from_message_id)
                    if target is None:
                        raise NotFoundError("Message to regenerate not found.")
                    if target.role == "assistant" and target.parent_id in by_id:
                        user_msg = by_id[target.parent_id]
                    else:
                        user_msg = target
                else:
                    if not payload.content.strip() and not payload.attachment_file_ids:
                        raise ValidationError("Message content or attachment is required.")

                    attachments_meta: list[dict[str, Any]] = []
                    for fid in payload.attachment_file_ids:
                        f_row = files_by_id.get(fid)
                        if f_row is not None:
                            attachments_meta.append(
                                {
                                    "file_id": str(f_row.id),
                                    "filename": f_row.filename,
                                    "content_type": f_row.content_type,
                                    "category": f_row.category,
                                }
                            )

                    parent_id = (
                        payload.parent_id if payload.parent_id is not None else chat.active_leaf_id
                    )
                    user_msg = Message(
                        account_id=account_id,
                        chat_id=chat.id,
                        parent_id=parent_id,
                        role="user",
                        content=payload.content,
                        attachments_json=attachments_meta,
                    )
                    db.add(user_msg)
                    await db.flush()
                    by_id[user_msg.id] = user_msg
                    all_msgs.append(user_msg)
                    created_user_msg = True

                chain: list[Message] = []
                cur_id: UUID | None = user_msg.id
                seen: set[UUID] = set()
                while cur_id is not None and cur_id in by_id and cur_id not in seen:
                    seen.add(cur_id)
                    node = by_id[cur_id]
                    chain.append(node)
                    cur_id = node.parent_id
                chain.reverse()

                tool_settings = await get_or_create_tool_settings(db)
                tool_ctx = ToolRuntimeContext(
                    account_id=account_id,
                    db=db,
                    tool_settings=tool_settings,
                    chat_id=chat_id,
                    agent_id=chat.agent_id,
                )
                sys_msgs, tools, requires_approval = await _assemble_tools_and_system(
                    db, account=account, chat=chat, tool_ctx=tool_ctx, agent=agent
                )

                lc_messages: list[BaseMessage] = list(sys_msgs)
                for m in chain:
                    if m.role == "user":
                        lc_messages.append(
                            await _build_human_message(
                                db,
                                account_id=account_id,
                                provider_type=provider.provider_type,
                                text=m.content,
                                attachments=list(m.attachments_json or []),
                                files_by_id=files_by_id,
                            )
                        )
                    elif m.role == "assistant":
                        lc_messages.append(AIMessage(content=m.content))

                await db.commit()
                prep_ms = int((time.monotonic() - t_start) * 1000)

                user_msg_payload = None
                if created_user_msg:
                    user_siblings = _compute_sibling_ids(all_msgs, user_msg.parent_id, user_msg.id)
                    user_msg_payload = _to_message_read(user_msg, user_siblings).model_dump(
                        mode="json"
                    )

                yield format_sse(
                    "run_started",
                    {
                        "chat_id": str(chat_id),
                        "user_message_id": str(user_msg.id),
                        "provider_type": provider.provider_type,
                        "model_id": model_id,
                        **({"user_message": user_msg_payload} if user_msg_payload else {}),
                    },
                )

                llm = build_chat_model(
                    provider,
                    account_id=account_id,
                    model_id=model_id,
                    temperature=agent.temperature if agent else None,
                    max_tokens=agent.max_tokens if agent else None,
                    streaming=True,
                )

                ttft_ms: int | None = None
                run_result = AgentRunResult()
                async for evt_name, evt_data in run_langgraph_agent_stream(
                    llm=llm,
                    messages=lc_messages,
                    tools=tools,
                    ctx=tool_ctx,
                    requires_approval_tools=requires_approval,
                ):
                    if evt_name == "_result":
                        run_result = evt_data["result"]
                    else:
                        if evt_name == "approval_required":
                            # Persist partial assistant message + ToolApproval row cleanly
                            continue
                        if ttft_ms is None and evt_name in {"text_delta", "thinking_delta"}:
                            ttft_ms = int((time.monotonic() - t_start) * 1000)
                        yield format_sse(evt_name, evt_data)

                latency_ms = int((time.monotonic() - t_start) * 1000)

                assistant_msg = Message(
                    account_id=account_id,
                    chat_id=chat_id,
                    parent_id=user_msg.id,
                    role="assistant",
                    content=run_result.text,
                    reasoning_content=run_result.reasoning or None,
                    tool_calls_json=run_result.tool_calls,
                    artifacts_json=run_result.artifacts,
                    provider_type=provider.provider_type,
                    model_id=model_id,
                    input_tokens=run_result.input_tokens,
                    output_tokens=run_result.output_tokens,
                    latency_ms=latency_ms,
                )
                db.add(assistant_msg)
                await db.flush()
                all_msgs.append(assistant_msg)

                chat.active_leaf_id = assistant_msg.id

                if run_result.pending_approval is not None:
                    approval = ToolApproval(
                        account_id=account_id,
                        chat_id=chat_id,
                        message_id=assistant_msg.id,
                        tool_call_id=run_result.pending_approval["tool_call_id"],
                        tool_name=run_result.pending_approval["tool_name"],
                        args_json=run_result.pending_approval["args"],
                        status="pending",
                    )
                    db.add(approval)
                    await db.flush()
                    await db.commit()
                    yield format_sse(
                        "approval_required",
                        {
                            "approval_id": str(approval.id),
                            "message_id": str(assistant_msg.id),
                            **run_result.pending_approval,
                        },
                    )
                    return

                usage_row = await record_usage_event(
                    db,
                    provider_type=provider.provider_type,
                    model_id=model_id,
                    call_type="chat",
                    input_tokens=run_result.input_tokens,
                    output_tokens=run_result.output_tokens,
                    cached_tokens=run_result.cached_tokens,
                    reasoning_tokens=run_result.reasoning_tokens,
                    latency_ms=latency_ms,
                    chat_id=chat_id,
                    agent_id=chat.agent_id,
                )
                await db.commit()

                asst_siblings = _compute_sibling_ids(
                    all_msgs, assistant_msg.parent_id, assistant_msg.id
                )
                asst_payload = _to_message_read(assistant_msg, asst_siblings).model_dump(
                    mode="json"
                )

                needs_title = is_first_turn or (chat.title == "New Chat" and len(all_msgs) <= 3)

                yield format_sse(
                    "usage_recorded",
                    {
                        "input_tokens": run_result.input_tokens,
                        "output_tokens": run_result.output_tokens,
                        "estimated_cost_usd": str(usage_row.estimated_cost_usd),
                        "latency_ms": latency_ms,
                    },
                )
                yield format_sse(
                    "run_completed",
                    {
                        "chat_id": str(chat_id),
                        "assistant_message_id": str(assistant_msg.id),
                        "message": asst_payload,
                        "title_pending": needs_title,
                    },
                )

                # Run title generation & memory distillation AFTER run_completed
                # so the SSE stream closes immediately.
                if needs_title:
                    _spawn_background_task(
                        _maybe_generate_title(
                            account_id=account_id,
                            chat_id=chat_id,
                            provider=provider,
                            model_id=model_id,
                            user_text=user_msg.content,
                            assistant_text=run_result.text,
                        )
                    )

                if agent is None or agent.memory_enabled:
                    _spawn_background_task(distill_chat_background(account_id, chat_id))

                logger.info(
                    "chat_turn_timing chat_id=%s prep_ms=%d ttft_ms=%s total_ms=%d",
                    chat_id,
                    prep_ms,
                    ttft_ms if ttft_ms is not None else -1,
                    int((time.monotonic() - t_start) * 1000),
                )
    except Exception as exc:
        err_code, err_detail = format_provider_error_info(exc)
        yield format_sse("error", {"detail": err_detail, "code": err_code})


async def stream_tool_approval_resume(
    *,
    account: Account,
    chat_id: UUID,
    approval_id: UUID,
    approved: bool,
) -> AsyncIterator[str]:
    """Execute or deny a paused tool call and resume the LangGraph response stream."""
    account_id = account.id
    t_start = time.monotonic()

    try:
        async with async_session_factory() as db:
            with bind_tenant_context(account_id):
                await set_postgres_rls_context(db, account_id)
                res = await db.execute(
                    select(ToolApproval).where(
                        ToolApproval.id == approval_id,
                        ToolApproval.chat_id == chat_id,
                    )
                )
                approval = res.scalar_one_or_none()
                if approval is None:
                    raise NotFoundError("Tool approval request not found.")
                if approval.status != "pending":
                    raise ValidationError("This tool approval has already been resolved.")

                chat = await get_chat(db, chat_id)
                agent: Agent | None = None
                if chat.agent_id is not None:
                    a_res = await db.execute(select(Agent).where(Agent.id == chat.agent_id))
                    agent = a_res.scalar_one_or_none()
                msg_res = await db.execute(select(Message).where(Message.id == approval.message_id))
                assistant_msg = msg_res.scalar_one()

                provider, model_id = await _resolve_provider_and_model(
                    db, provider_id=chat.provider_id, model_id=chat.model_id
                )
                tool_settings = await get_or_create_tool_settings(db)
                tool_ctx = ToolRuntimeContext(
                    account_id=account_id,
                    db=db,
                    tool_settings=tool_settings,
                    chat_id=chat_id,
                    agent_id=chat.agent_id,
                )
                sys_msgs, tools, requires_approval = await _assemble_tools_and_system(
                    db, account=account, chat=chat, tool_ctx=tool_ctx, agent=agent
                )
                tool_map = {t.name: t for t in tools}

                if approved:
                    approval.status = "approved"
                    t0 = time.monotonic()
                    tool_obj = tool_map.get(approval.tool_name)
                    if tool_obj is None:
                        status_val = "error"
                        tool_output = json.dumps({"status": "error", "detail": "Tool unavailable."})
                    else:
                        try:
                            raw_out = await tool_obj.ainvoke(approval.args_json)
                            status_val = "completed"
                            tool_output = (
                                raw_out
                                if isinstance(raw_out, str)
                                else json.dumps(raw_out, default=str)
                            )
                        except Exception as exc:
                            status_val = "error"
                            tool_output = json.dumps({"status": "error", "detail": str(exc)})
                    dur = int((time.monotonic() - t0) * 1000)
                else:
                    approval.status = "denied"
                    status_val = "denied"
                    dur = 0
                    tool_output = json.dumps(
                        {"status": "denied", "detail": "User denied execution of this tool."}
                    )

                updated_calls = list(assistant_msg.tool_calls_json or [])
                for tc in updated_calls:
                    if tc.get("id") == approval.tool_call_id:
                        tc["status"] = status_val
                        tc["output"] = tool_output[:16000]
                        tc["duration_ms"] = dur
                assistant_msg.tool_calls_json = updated_calls
                await db.flush()

                yield format_sse(
                    "tool_call_result",
                    {
                        "id": approval.tool_call_id,
                        "name": approval.tool_name,
                        "status": status_val,
                        "output": tool_output[:16000],
                        "duration_ms": dur,
                    },
                )
                for art in tool_ctx.emitted_artifacts:
                    assistant_msg.artifacts_json = [*list(assistant_msg.artifacts_json or []), art]
                    yield format_sse("artifact_created", art)

                # Build continuation messages with the resolved ToolMessage
                detail = await get_chat_detail(db, chat_id)
                lc_messages: list[BaseMessage] = list(sys_msgs)
                for m in detail.messages:
                    if m.id == assistant_msg.id:
                        break
                    if m.role == "user":
                        lc_messages.append(HumanMessage(content=m.content))
                    elif m.role == "assistant":
                        lc_messages.append(AIMessage(content=m.content))

                lc_messages.append(
                    AIMessage(
                        content=assistant_msg.content,
                        tool_calls=[
                            {
                                "id": approval.tool_call_id,
                                "name": approval.tool_name,
                                "args": approval.args_json,
                            }
                        ],
                    )
                )
                lc_messages.append(
                    ToolMessage(
                        content=tool_output,
                        tool_call_id=approval.tool_call_id,
                        name=approval.tool_name,
                    )
                )

                llm = build_chat_model(
                    provider, account_id=account_id, model_id=model_id, streaming=True
                )
                run_result = AgentRunResult()
                async for evt_name, evt_data in run_langgraph_agent_stream(
                    llm=llm,
                    messages=lc_messages,
                    tools=tools,
                    ctx=tool_ctx,
                    requires_approval_tools=requires_approval,
                ):
                    if evt_name == "_result":
                        run_result = evt_data["result"]
                    elif evt_name != "approval_required":
                        yield format_sse(evt_name, evt_data)

                assistant_msg.content = (assistant_msg.content + "\n" + run_result.text).strip()
                assistant_msg.tool_calls_json = [*updated_calls, *run_result.tool_calls]
                assistant_msg.artifacts_json = [
                    *list(assistant_msg.artifacts_json or []),
                    *run_result.artifacts,
                ]
                assistant_msg.input_tokens += run_result.input_tokens
                assistant_msg.output_tokens += run_result.output_tokens
                latency_ms = int((time.monotonic() - t_start) * 1000)

                assistant_msg.latency_ms = latency_ms
                await record_usage_event(
                    db,
                    provider_type=provider.provider_type,
                    model_id=model_id,
                    call_type="tool_loop",
                    input_tokens=run_result.input_tokens,
                    output_tokens=run_result.output_tokens,
                    latency_ms=latency_ms,
                    chat_id=chat_id,
                    agent_id=chat.agent_id,
                )
                await db.commit()
                resumed_payload = _to_message_read(assistant_msg, [assistant_msg.id]).model_dump(
                    mode="json"
                )
                yield format_sse(
                    "run_completed",
                    {
                        "chat_id": str(chat_id),
                        "assistant_message_id": str(assistant_msg.id),
                        "message": resumed_payload,
                    },
                )
    except Exception as exc:
        err_code, err_detail = format_provider_error_info(exc)
        yield format_sse("error", {"detail": err_detail, "code": err_code})

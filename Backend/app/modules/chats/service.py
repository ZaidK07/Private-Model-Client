import time
from collections import defaultdict
from collections.abc import AsyncIterator
from typing import Any
from uuid import UUID

import httpx
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.crypto import decrypt_secret
from app.common.db import async_session_factory
from app.common.exceptions import NotFoundError, ValidationError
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
from app.modules.chats.models import Chat, Message
from app.modules.chats.schemas import (
    ChatCreate,
    ChatDetailRead,
    ChatRead,
    ChatStreamRequest,
    ChatUpdate,
    MessageRead,
)
from app.modules.files.models import StoredFile
from app.modules.providers.models import ProviderConfig
from app.modules.usage.service import record_usage_event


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
    chat = Chat(
        account_id=aid,
        title=(payload.title or "New Chat").strip() or "New Chat",
        agent_id=payload.agent_id,
        provider_id=payload.provider_id,
        model_id=payload.model_id,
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
        select(Message)
        .where(Message.chat_id == chat_id)
        .order_by(Message.created_at.asc())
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

    items = [
        _to_message_read(m, [s.id for s in children_map.get(m.parent_id, [])])
        for m in path
    ]
    return ChatDetailRead(chat=ChatRead.model_validate(chat), messages=items)


async def switch_chat_branch(
    db: AsyncSession, chat_id: UUID, target_message_id: UUID
) -> ChatDetailRead:
    chat = await get_chat(db, chat_id)
    res = await db.execute(
        select(Message)
        .where(Message.chat_id == chat_id)
        .order_by(Message.created_at.asc())
    )
    all_msgs = list(res.scalars().all())
    by_id = {m.id: m for m in all_msgs}
    if target_message_id not in by_id:
        raise NotFoundError("Target branch message not found.")

    children_map: dict[UUID | None, list[Message]] = defaultdict(list)
    for m in all_msgs:
        children_map[m.parent_id].append(m)

    # Walk down to the latest leaf in the chosen subtree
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
        models = list(provider.models_json or [])
        if not models:
            raise ValidationError(
                f"Provider '{provider.label}' has no models configured. Sync or add a model ID."
            )
        chosen_model = models[0]
    return provider, chosen_model


async def _transcribe_audio_fallback(
    db: AsyncSession, account_id: UUID, filename: str, data: bytes, content_type: str
) -> str | None:
    """Transcribe audio attachment using an enabled OpenAI/compatible provider if available."""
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
) -> HumanMessage:
    if not attachments:
        return HumanMessage(content=text)

    blocks: list[dict[str, Any]] = []
    text_sections: list[str] = [text] if text else []

    for att in attachments:
        file_id = UUID(str(att["file_id"]))
        res = await db.execute(select(StoredFile).where(StoredFile.id == file_id))
        f = res.scalar_one_or_none()
        if f is None:
            continue

        if is_image_content_type(f.content_type, f.filename):
            try:
                raw = await s3_storage.download_bytes(f.s3_key)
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
                raw = await s3_storage.download_bytes(f.s3_key)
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
                        text_sections.append(
                            f"### Audio Transcript ({f.filename})\n{transcript}"
                        )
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
                    raw = await s3_storage.download_bytes(f.s3_key)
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
    """Normalize text and reasoning/thinking deltas across LangChain providers."""
    thinking = ""
    text = ""

    add_kwargs = getattr(chunk, "additional_kwargs", None) or {}
    if isinstance(add_kwargs.get("reasoning_content"), str):
        thinking += add_kwargs["reasoning_content"]

    content = getattr(chunk, "content", "")
    if isinstance(content, str):
        text += content
    elif isinstance(content, list):
        for part in content:
            if isinstance(part, str):
                text += part
            elif isinstance(part, dict):
                ptype = part.get("type")
                if ptype == "thinking" and isinstance(part.get("thinking"), str):
                    thinking += part["thinking"]
                elif ptype == "text" and isinstance(part.get("text"), str):
                    text += part["text"]
    return thinking, text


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
                    resp.content if isinstance(resp.content, str) else str(resp.content)
                ).strip().strip('"\'.')[:120]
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


async def stream_chat_turn(
    *,
    account: Account,
    chat_id: UUID,
    payload: ChatStreamRequest,
) -> AsyncIterator[str]:
    """Stream an assistant response over SSE, persisting message tree & usage."""
    account_id = account.id
    t_start = time.monotonic()

    try:
        async with async_session_factory() as db:
            with bind_tenant_context(account_id):
                await set_postgres_rls_context(db, account_id)
                chat = await get_chat(db, chat_id)

                chosen_provider_id = payload.provider_id or chat.provider_id
                chosen_model_id = payload.model_id or chat.model_id
                provider, model_id = await _resolve_provider_and_model(
                    db, provider_id=chosen_provider_id, model_id=chosen_model_id
                )
                if payload.provider_id:
                    chat.provider_id = payload.provider_id
                if payload.model_id:
                    chat.model_id = payload.model_id

                # Load existing messages in chat
                msg_res = await db.execute(
                    select(Message)
                    .where(Message.chat_id == chat_id)
                    .order_by(Message.created_at.asc())
                )
                all_msgs = list(msg_res.scalars().all())
                by_id = {m.id: m for m in all_msgs}
                is_first_turn = len(all_msgs) == 0

                if payload.regenerate_from_message_id is not None:
                    target = by_id.get(payload.regenerate_from_message_id)
                    if target is None:
                        raise NotFoundError("Message to regenerate not found.")
                    # If target is assistant, keep its parent user message; if user, use it directly
                    if target.role == "assistant" and target.parent_id in by_id:
                        user_msg = by_id[target.parent_id]
                    else:
                        user_msg = target
                else:
                    if not payload.content.strip() and not payload.attachment_file_ids:
                        raise ValidationError("Message content or attachment is required.")

                    attachments_meta: list[dict[str, Any]] = []
                    for fid in payload.attachment_file_ids:
                        f_res = await db.execute(select(StoredFile).where(StoredFile.id == fid))
                        f_row = f_res.scalar_one_or_none()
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
                    await db.refresh(user_msg)
                    by_id[user_msg.id] = user_msg

                # Build ancestor chain from root to user_msg
                chain: list[Message] = []
                cur_id: UUID | None = user_msg.id
                seen: set[UUID] = set()
                while cur_id is not None and cur_id in by_id and cur_id not in seen:
                    seen.add(cur_id)
                    node = by_id[cur_id]
                    chain.append(node)
                    cur_id = node.parent_id
                chain.reverse()

                # Assemble 3-tier system prompt
                sys_parts: list[str] = []
                if account.profile_bio:
                    sys_parts.append(f"User Profile:\n{account.profile_bio}")
                if account.global_instructions:
                    sys_parts.append(f"Global Instructions:\n{account.global_instructions}")
                if chat.system_prompt_override:
                    sys_parts.append(f"Chat Instructions:\n{chat.system_prompt_override}")

                lc_messages: list[BaseMessage] = []
                if sys_parts:
                    lc_messages.append(SystemMessage(content="\n\n".join(sys_parts)))

                for m in chain:
                    if m.role == "user":
                        lc_messages.append(
                            await _build_human_message(
                                db,
                                account_id=account_id,
                                provider_type=provider.provider_type,
                                text=m.content,
                                attachments=list(m.attachments_json or []),
                            )
                        )
                    elif m.role == "assistant":
                        lc_messages.append(AIMessage(content=m.content))

                await db.commit()

                yield format_sse(
                    "run_started",
                    {
                        "chat_id": str(chat_id),
                        "user_message_id": str(user_msg.id),
                        "provider_type": provider.provider_type,
                        "model_id": model_id,
                    },
                )

                llm = build_chat_model(
                    provider,
                    account_id=account_id,
                    model_id=model_id,
                    streaming=True,
                )

                full_text: list[str] = []
                full_thinking: list[str] = []
                in_tokens = 0
                out_tokens = 0
                cached_tokens = 0
                reasoning_tokens = 0

                async for chunk in llm.astream(lc_messages):
                    thinking_delta, text_delta = _extract_chunk_parts(chunk)
                    if thinking_delta:
                        full_thinking.append(thinking_delta)
                        yield format_sse("thinking_delta", {"delta": thinking_delta})
                    if text_delta:
                        full_text.append(text_delta)
                        yield format_sse("text_delta", {"delta": text_delta})

                    usage = getattr(chunk, "usage_metadata", None) or {}
                    if usage:
                        in_tokens = int(usage.get("input_tokens") or in_tokens)
                        out_tokens = int(usage.get("output_tokens") or out_tokens)
                        in_details = usage.get("input_token_details") or {}
                        out_details = usage.get("output_token_details") or {}
                        cached_tokens = int(in_details.get("cache_read") or cached_tokens)
                        reasoning_tokens = int(out_details.get("reasoning") or reasoning_tokens)

                assistant_text = "".join(full_text)
                reasoning_text = "".join(full_thinking) or None
                latency_ms = int((time.monotonic() - t_start) * 1000)

                assistant_msg = Message(
                    account_id=account_id,
                    chat_id=chat_id,
                    parent_id=user_msg.id,
                    role="assistant",
                    content=assistant_text,
                    reasoning_content=reasoning_text,
                    provider_type=provider.provider_type,
                    model_id=model_id,
                    input_tokens=in_tokens,
                    output_tokens=out_tokens,
                    latency_ms=latency_ms,
                )
                db.add(assistant_msg)
                await db.flush()
                await db.refresh(assistant_msg)

                chat_row = await get_chat(db, chat_id)
                chat_row.active_leaf_id = assistant_msg.id

                usage_row = await record_usage_event(
                    db,
                    provider_type=provider.provider_type,
                    model_id=model_id,
                    call_type="chat",
                    input_tokens=in_tokens,
                    output_tokens=out_tokens,
                    cached_tokens=cached_tokens,
                    reasoning_tokens=reasoning_tokens,
                    latency_ms=latency_ms,
                    chat_id=chat_id,
                    agent_id=chat_row.agent_id,
                )
                await db.commit()

                yield format_sse(
                    "usage_recorded",
                    {
                        "input_tokens": in_tokens,
                        "output_tokens": out_tokens,
                        "estimated_cost_usd": str(usage_row.estimated_cost_usd),
                        "latency_ms": latency_ms,
                    },
                )

                if is_first_turn or chat_row.title == "New Chat":
                    new_title = await _maybe_generate_title(
                        account_id=account_id,
                        chat_id=chat_id,
                        provider=provider,
                        model_id=model_id,
                        user_text=user_msg.content,
                        assistant_text=assistant_text,
                    )
                    if new_title:
                        yield format_sse("title_updated", {"title": new_title})

                yield format_sse(
                    "run_completed",
                    {
                        "chat_id": str(chat_id),
                        "assistant_message_id": str(assistant_msg.id),
                    },
                )
    except Exception as exc:
        yield format_sse("error", {"detail": str(exc)})

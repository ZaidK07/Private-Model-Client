import io
from collections.abc import AsyncIterator
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID

from docx import Document as DocxDocument
from httpx import AsyncClient
from openpyxl import Workbook
from pptx import Presentation
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import Base
from app.common.parsing import extract_text_from_bytes
from app.common.tenant import bind_tenant_context
from app.modules.accounts.models import Account
from app.modules.chats import service as chat_service
from app.modules.chats.models import Message
from app.modules.chats.schemas import ChatCreate, ChatStreamRequest
from app.modules.providers.models import ProviderConfig


async def _register(client: AsyncClient, email: str) -> str:
    res = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "display_name": email.split("@")[0], "password": "Password123!"},
    )
    assert res.status_code == 201
    return res.json()["access_token"]


def test_document_extractors_csv_docx_pptx_xlsx() -> None:
    csv_out = extract_text_from_bytes(b"name,score\nAlice,99\nBob,88", filename="scores.csv")
    assert csv_out is not None and "| Alice | 99 |" in csv_out

    doc = DocxDocument()
    doc.add_paragraph("Quarterly Architecture Review")
    buf_docx = io.BytesIO()
    doc.save(buf_docx)
    docx_out = extract_text_from_bytes(buf_docx.getvalue(), filename="review.docx")
    assert docx_out is not None and "Quarterly Architecture Review" in docx_out

    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "PMC Roadmap"
    buf_pptx = io.BytesIO()
    prs.save(buf_pptx)
    pptx_out = extract_text_from_bytes(buf_pptx.getvalue(), filename="deck.pptx")
    assert pptx_out is not None and "PMC Roadmap" in pptx_out

    wb = Workbook()
    ws = wb.active
    ws.append(["Region", "ARR"])
    ws.append(["US", 120000])
    buf_xlsx = io.BytesIO()
    wb.save(buf_xlsx)
    xlsx_out = extract_text_from_bytes(buf_xlsx.getvalue(), filename="arr.xlsx")
    assert xlsx_out is not None and "120000" in xlsx_out


async def test_chat_crud_and_tenant_isolation(client: AsyncClient) -> None:
    tok1 = await _register(client, "chat1@example.com")
    tok2 = await _register(client, "chat2@example.com")

    created = await client.post(
        "/api/v1/chats",
        headers={"Authorization": f"Bearer {tok1}"},
        json={"title": "Secret Research"},
    )
    assert created.status_code == 201
    chat_id = created.json()["id"]

    # User 2 cannot list or fetch User 1's chat
    l2 = await client.get("/api/v1/chats", headers={"Authorization": f"Bearer {tok2}"})
    assert l2.status_code == 200 and l2.json() == []

    g2 = await client.get(f"/api/v1/chats/{chat_id}", headers={"Authorization": f"Bearer {tok2}"})
    assert g2.status_code == 404


async def test_chat_tree_branching_and_streaming(db_session: AsyncSession) -> None:
    acc = Account(email="stream@example.com", display_name="Streamer", password_hash="x")
    db_session.add(acc)
    await db_session.flush()

    with bind_tenant_context(acc.id):
        prov = ProviderConfig(
            account_id=acc.id,
            provider_type="openai",
            label="Test OpenAI",
            encrypted_api_key=None,
            models_json=["gpt-4o-mini"],
            enabled_models_json=["gpt-4o-mini"],
            is_default=True,
        )
        db_session.add(prov)
        await db_session.flush()

        chat = await chat_service.create_chat(db_session, ChatCreate(title="Branch Test"))
        m1 = Message(account_id=acc.id, chat_id=chat.id, parent_id=None, role="user", content="Hi")
        db_session.add(m1)
        await db_session.flush()

        a1 = Message(
            account_id=acc.id,
            chat_id=chat.id,
            parent_id=m1.id,
            role="assistant",
            content="Branch A",
        )
        a2 = Message(
            account_id=acc.id,
            chat_id=chat.id,
            parent_id=m1.id,
            role="assistant",
            content="Branch B",
        )
        db_session.add_all([a1, a2])
        await db_session.flush()
        chat.active_leaf_id = a2.id
        await db_session.flush()

        detail_b = await chat_service.get_chat_detail(db_session, chat.id)
        assert [m.content for m in detail_b.messages] == ["Hi", "Branch B"]
        assert len(detail_b.messages[1].sibling_ids) == 2

        detail_a = await chat_service.switch_chat_branch(db_session, chat.id, a1.id)
        assert [m.content for m in detail_a.messages] == ["Hi", "Branch A"]

        # Verify SSE event helper & chunk extractor
        thinking, text = chat_service._extract_chunk_parts(
            SimpleNamespace(
                additional_kwargs={"reasoning_content": "step1 "},
                content=[{"type": "text", "text": "Hello"}],
            )
        )
        assert thinking == "step1 "
        assert text == "Hello"


async def test_stream_turn_emits_sse_with_mock_llm() -> None:
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    import asyncio
    import json

    title_gate = asyncio.Event()

    class _FakeLLM:
        async def astream(self, _messages: list) -> AsyncIterator[SimpleNamespace]:
            yield SimpleNamespace(
                additional_kwargs={"reasoning_content": "Thinking..."},
                content="",
                usage_metadata=None,
            )
            yield SimpleNamespace(
                additional_kwargs={},
                content="Final answer.",
                usage_metadata={"input_tokens": 12, "output_tokens": 5},
            )

        async def ainvoke(self, _messages: list) -> SimpleNamespace:
            await title_gate.wait()
            return SimpleNamespace(
                content="Helpful Chat Title",
                usage_metadata={"input_tokens": 10, "output_tokens": 4},
            )

    async with sf() as db:
        acc = Account(email="sse@example.com", display_name="SSE", password_hash="x")
        db.add(acc)
        await db.commit()
        await db.refresh(acc)

        with bind_tenant_context(acc.id):
            prov = ProviderConfig(
                account_id=acc.id,
                provider_type="openai",
                label="Mock OpenAI",
                models_json=["gpt-4o-mini"],
                enabled_models_json=["gpt-4o-mini"],
                is_default=True,
            )
            db.add(prov)
            await db.flush()
            chat = await chat_service.create_chat(db, ChatCreate())
            await db.commit()
            chat_id: UUID = chat.id

    with (
        patch.object(chat_service, "async_session_factory", sf),
        patch.object(chat_service, "build_chat_model", return_value=_FakeLLM()),
    ):
        events: list[str] = []
        # Stream MUST complete immediately while title generation is still blocked on title_gate.
        async for chunk in chat_service.stream_chat_turn(
            account=acc,
            chat_id=chat_id,
            payload=ChatStreamRequest(content="Explain PMC"),
        ):
            events.append(chunk)

        joined = "".join(events)
        assert "event: run_started" in joined
        assert "event: thinking_delta" in joined
        assert "event: text_delta" in joined
        assert "event: usage_recorded" in joined
        assert "event: run_completed" in joined
        assert "event: title_updated" not in joined

        completed_frame = [e for e in events if e.startswith("event: run_completed")][0]
        completed_data = json.loads(completed_frame.split("data: ", 1)[1])
        assert completed_data["title_pending"] is True
        assert completed_data["message"]["content"] == "Final answer."
        assert completed_data["message"]["reasoning_content"] == "Thinking..."

        # Now release background title generation and verify it persists cleanly.
        title_gate.set()
        if chat_service._BACKGROUND_TASKS:
            await asyncio.gather(*list(chat_service._BACKGROUND_TASKS), return_exceptions=True)

    async with sf() as db:
        with bind_tenant_context(acc.id):
            updated_chat = await chat_service.get_chat(db, chat_id)
            assert updated_chat.title == "Helpful Chat Title"

    await engine.dispose()


async def test_agent_runner_streams_tokens_immediately_and_runs_tools_concurrently() -> None:
    import asyncio
    import time

    from langchain_core.messages import AIMessageChunk, HumanMessage
    from langchain_core.tools import StructuredTool

    from app.common.agent_runner import run_langgraph_agent_stream
    from app.tools import ToolRuntimeContext

    chunk2_gate = asyncio.Event()

    class _StreamingLLM:
        def bind_tools(self, _tools: list) -> "_StreamingLLM":
            return self

        async def astream(self, _messages: list) -> AsyncIterator[AIMessageChunk]:
            yield AIMessageChunk(content="first ")
            await chunk2_gate.wait()
            yield AIMessageChunk(content="second")

    ctx = ToolRuntimeContext(
        account_id=UUID("00000000-0000-0000-0000-000000000001"),
        db=None,  # type: ignore[arg-type]
        tool_settings=None,  # type: ignore[arg-type]
        chat_id=UUID("00000000-0000-0000-0000-000000000002"),
    )

    seen_deltas: list[str] = []
    async for evt_name, evt_data in run_langgraph_agent_stream(
        llm=_StreamingLLM(),  # type: ignore[arg-type]
        messages=[HumanMessage(content="hi")],
        tools=[],
        ctx=ctx,
    ):
        if evt_name == "text_delta":
            seen_deltas.append(str(evt_data["delta"]))
            if seen_deltas == ["first "]:
                # Proves chunk 1 was yielded BEFORE chunk 2 even became available!
                chunk2_gate.set()

    assert seen_deltas == ["first ", "second"]

    async def _slow_tool(label: str) -> str:
        await asyncio.sleep(0.08)
        return f"done:{label}"

    tool_a = StructuredTool.from_function(coroutine=_slow_tool, name="mock_a", description="a")
    tool_b = StructuredTool.from_function(coroutine=_slow_tool, name="mock_b", description="b")

    class _ToolCallingLLM:
        def __init__(self) -> None:
            self.calls = 0

        def bind_tools(self, _tools: list) -> "_ToolCallingLLM":
            return self

        async def astream(self, _messages: list) -> AsyncIterator[AIMessageChunk]:
            self.calls += 1
            if self.calls == 1:
                yield AIMessageChunk(
                    content="",
                    tool_calls=[
                        {"id": "c1", "name": "mock_a", "args": {"label": "a"}},
                        {"id": "c2", "name": "mock_b", "args": {"label": "b"}},
                    ],
                )
            else:
                yield AIMessageChunk(content="all done")

    t0 = time.monotonic()
    tool_results: list[str] = []
    async for evt_name, evt_data in run_langgraph_agent_stream(
        llm=_ToolCallingLLM(),  # type: ignore[arg-type]
        messages=[HumanMessage(content="run both")],
        tools=[tool_a, tool_b],
        ctx=ctx,
    ):
        if evt_name == "tool_call_result":
            tool_results.append(str(evt_data["output"]))
    elapsed = time.monotonic() - t0
    assert sorted(tool_results) == ["done:a", "done:b"]
    # Two 80ms tools run concurrently (~80ms), well below sequential 160ms.
    assert elapsed < 0.14


def test_format_provider_error_info_uses_custom_concise_messages() -> None:
    from app.common.exceptions import format_provider_error_info, is_high_demand_error

    google_503 = RuntimeError(
        "503 UNAVAILABLE. {'error': {'code': 503, 'message': 'This model is currently "
        "experiencing high demand. Spikes in demand are usually temporary.', "
        "'status': 'UNAVAILABLE'}}"
    )
    assert is_high_demand_error(google_503) is True
    code, msg = format_provider_error_info(google_503)
    assert code == "high_demand"
    assert "high demand" in msg.lower()
    assert "{" not in msg

    rate_err = RuntimeError("Error code: 429 - ResourceExhausted: requests per minute exceeded")
    assert is_high_demand_error(rate_err) is False
    assert format_provider_error_info(rate_err)[0] == "rate_limit"

    quota_err = RuntimeError("insufficient_quota: billing limit reached https://example.com/docs")
    assert is_high_demand_error(quota_err) is False
    code, msg = format_provider_error_info(quota_err)
    assert code == "quota_exceeded"
    assert "https://" not in msg

    mystery = RuntimeError("WeirdInternalSDKBlob foo=bar baz=qux {'trace': 'secret'}")
    code, msg = format_provider_error_info(mystery)
    assert code == "provider_error"
    assert "secret" not in msg


async def test_agent_runner_retries_high_demand_and_emits_notice() -> None:
    import pytest
    from langchain_core.messages import AIMessageChunk, HumanMessage

    from app.common.agent_runner import run_langgraph_agent_stream
    from app.tools import ToolRuntimeContext

    ctx = ToolRuntimeContext(
        account_id=UUID("00000000-0000-0000-0000-000000000001"),
        db=None,  # type: ignore[arg-type]
        tool_settings=None,  # type: ignore[arg-type]
        chat_id=UUID("00000000-0000-0000-0000-000000000002"),
    )

    class _FlakyDemandLLM:
        def __init__(self) -> None:
            self.attempts = 0

        def bind_tools(self, _tools: list) -> "_FlakyDemandLLM":
            return self

        async def astream(self, _messages: list) -> AsyncIterator[AIMessageChunk]:
            self.attempts += 1
            if self.attempts == 1:
                raise RuntimeError("503 UNAVAILABLE: This model is experiencing high demand.")
            yield AIMessageChunk(content="Recovered response.")

    flaky = _FlakyDemandLLM()
    events: list[tuple[str, dict]] = []
    async for evt_name, evt_data in run_langgraph_agent_stream(
        llm=flaky,  # type: ignore[arg-type]
        messages=[HumanMessage(content="hello")],
        tools=[],
        ctx=ctx,
        retry_delays=(0.0, 0.0),
    ):
        events.append((evt_name, evt_data))

    assert flaky.attempts == 2
    assert any(name == "retry_notice" for name, _ in events)
    assert any(
        name == "text_delta" and data["delta"] == "Recovered response."
        for name, data in events
    )

    class _QuotaLLM:
        def __init__(self) -> None:
            self.attempts = 0

        def bind_tools(self, _tools: list) -> "_QuotaLLM":
            return self

        async def astream(self, _messages: list) -> AsyncIterator[AIMessageChunk]:
            self.attempts += 1
            raise RuntimeError("429 insufficient_quota")
            yield AIMessageChunk(content="never")  # pragma: no cover

    quota_llm = _QuotaLLM()
    with pytest.raises(RuntimeError, match="insufficient_quota"):
        async for _ in run_langgraph_agent_stream(
            llm=quota_llm,  # type: ignore[arg-type]
            messages=[HumanMessage(content="hello")],
            tools=[],
            ctx=ctx,
            retry_delays=(0.0, 0.0),
        ):
            pass
    assert quota_llm.attempts == 1

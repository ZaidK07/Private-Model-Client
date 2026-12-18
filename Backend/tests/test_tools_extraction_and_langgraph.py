from collections.abc import AsyncIterator
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from langchain_core.messages import HumanMessage
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.agent_runner import run_langgraph_agent_stream
from app.common.tenant import bind_tenant_context
from app.modules.accounts.models import Account
from app.modules.providers.models import AccountToolSettings
from app.tools import ToolRuntimeContext
from app.tools.diagrams import create_visual_artifact
from app.tools.files import create_downloadable_file
from app.tools.math_time import convert_datetime_timezone, evaluate_math
from app.tools.registry import build_builtin_tools
from app.tools.research import _extract_youtube_video_id
from app.tools.web_extract import extract_url_content, find_in_page, read_page_chunk
from app.tools.web_search import run_web_search


def test_math_time_diagrams_and_youtube_helpers() -> None:
    math_res = evaluate_math(expression="(2**10 + 24) / 4")
    assert math_res["status"] == "ok"
    assert math_res["exact"] == "262"

    bad_math = evaluate_math(expression="__import__('os').system('ls')")
    assert bad_math["status"] == "error"

    tz_res = convert_datetime_timezone(
        action="convert",
        datetime_iso="2026-12-18T12:00:00+00:00",
        from_tz="UTC",
        to_tz="Asia/Kolkata",
    )
    assert tz_res["status"] == "ok"
    assert "17:30:00" in tz_res["formatted"]

    assert _extract_youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert _extract_youtube_video_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"


async def test_file_and_artifact_tools_upload_to_s3(db_session: AsyncSession) -> None:
    acc = Account(email="tools@example.com", display_name="Tools", password_hash="x")
    db_session.add(acc)
    await db_session.flush()

    with bind_tenant_context(acc.id):
        ctx = ToolRuntimeContext(account_id=acc.id, db=db_session)

        art_res = create_visual_artifact(
            ctx,
            artifact_type="mermaid",
            title="Architecture",
            content="flowchart LR\n  A[Client] --> B[API]",
        )
        assert art_res["status"] == "ok"
        assert len(ctx.emitted_artifacts) == 1

        with patch(
            "app.modules.files.service.s3_storage.upload_bytes", new_callable=AsyncMock
        ) as up:
            up.return_value = f"accounts/{acc.id}/generated/report.xlsx"
            f_res = await create_downloadable_file(
                ctx,
                filename="report",
                format="xlsx",
                rows=[["Metric", "Value"], ["Users", 42]],
                title="Summary",
            )
            assert f_res["status"] == "ok"
            assert f_res["filename"] == "report.xlsx"
            assert up.await_count == 1
            assert len(ctx.emitted_artifacts) == 2


async def test_web_search_falls_back_to_duckduckgo_on_byok_failure(
    db_session: AsyncSession,
) -> None:
    acc_id = uuid4()
    settings = AccountToolSettings(account_id=acc_id, search_provider="tavily")
    ctx = ToolRuntimeContext(account_id=acc_id, db=db_session, tool_settings=settings)

    with patch(
        "app.tools.web_search._ddg_search_sync",
        return_value=[
            {
                "title": "PMC",
                "url": "https://example.com",
                "snippet": "Private Client",
                "source": "duckduckgo",
            }
        ],
    ):
        res = await run_web_search(ctx, query="PMC client", max_results=3)
    assert res["provider"] == "duckduckgo"
    assert len(res["results"]) == 1


async def test_web_extract_escalates_spa_to_playwright_and_supports_chunking(
    db_session: AsyncSession,
) -> None:
    acc_id = uuid4()
    ctx = ToolRuntimeContext(account_id=acc_id, db=db_session)
    spa_html = b'<html><head><title>SPA</title></head><body><div id="root"></div></body></html>'
    rendered_html = (
        "<html><head><title>Rendered Docs</title></head><body><main><h1>API Guide</h1>"
        + "<p>Detailed documentation paragraph explaining authentication and endpoints.</p>" * 12
        + "</main></body></html><!--PMC_INNER_TEXT-->API Guide Detailed documentation"
    )

    with (
        patch(
            "app.tools.web_extract.validate_public_url",
            new_callable=AsyncMock,
            return_value="https://example.com/docs",
        ),
        patch(
            "app.tools.web_extract._fetch_http_with_ssrf_redirects",
            new_callable=AsyncMock,
            return_value=(200, "https://example.com/docs", "text/html", spa_html),
        ),
        patch(
            "app.tools.web_extract._fetch_with_playwright",
            new_callable=AsyncMock,
            return_value=(200, "https://example.com/docs", rendered_html),
        ),
    ):
        extracted = await extract_url_content(ctx, url="https://example.com/docs", max_chars=200)
        assert extracted["status"] == "ok"
        assert extracted["stage"] == "playwright_rendered"
        assert "API Guide" in extracted["content"]
        assert extracted["has_more"] is True

        next_chunk = await read_page_chunk(
            ctx, url="https://example.com/docs", offset=200, max_chars=200
        )
        assert next_chunk["cached"] is True

        found = await find_in_page(ctx, url="https://example.com/docs", query="authentication")
        assert len(found["matches"]) >= 1


async def test_web_extract_reports_explicit_block_without_hallucinating(
    db_session: AsyncSession,
) -> None:
    acc_id = uuid4()
    ctx = ToolRuntimeContext(account_id=acc_id, db=db_session)
    blocked_html = (
        b"<html><body><h1>Attention Required! | Cloudflare</h1>"
        b"<p>Please verify you are human.</p></body></html>"
    )

    with (
        patch(
            "app.tools.web_extract.validate_public_url",
            new_callable=AsyncMock,
            return_value="https://protected.example.com/",
        ),
        patch(
            "app.tools.web_extract._fetch_http_with_ssrf_redirects",
            new_callable=AsyncMock,
            return_value=(403, "https://protected.example.com/", "text/html", blocked_html),
        ),
        patch(
            "app.tools.web_extract._fetch_with_playwright",
            new_callable=AsyncMock,
            return_value=(
                403,
                "https://protected.example.com/",
                blocked_html.decode() + "\n<!--PMC_INNER_TEXT-->verify you are human",
            ),
        ),
    ):
        res = await extract_url_content(ctx, url="https://protected.example.com/")
        assert res["status"] == "EXTRACTION_BLOCKED"


async def test_langgraph_agent_executes_tool_and_pauses_on_approval(
    db_session: AsyncSession,
) -> None:
    from langchain_core.messages import AIMessageChunk

    acc = Account(email="lg@example.com", display_name="LG", password_hash="x")
    db_session.add(acc)
    await db_session.flush()

    with bind_tenant_context(acc.id):
        ctx = ToolRuntimeContext(account_id=acc.id, db=db_session)
        tools = build_builtin_tools(ctx, enabled_names={"calculator"})

        class _ToolLoopLLM:
            def __init__(self) -> None:
                self.turn = 0

            def bind_tools(self, _tools: list) -> "_ToolLoopLLM":
                return self

            async def astream(self, _messages: list) -> AsyncIterator[AIMessageChunk]:
                self.turn += 1
                if self.turn == 1:
                    yield AIMessageChunk(
                        content="",
                        tool_calls=[
                            {"id": "tc_1", "name": "calculator", "args": {"expression": "6 * 7"}}
                        ],
                    )
                else:
                    yield AIMessageChunk(
                        content="The answer is 42.",
                        usage_metadata={"input_tokens": 15, "output_tokens": 6, "total_tokens": 21},
                    )

        events: list[tuple[str, dict]] = []
        async for evt_name, evt_data in run_langgraph_agent_stream(
            llm=_ToolLoopLLM(),  # type: ignore[arg-type]
            messages=[HumanMessage(content="What is 6*7?")],
            tools=tools,
            ctx=ctx,
        ):
            events.append((evt_name, evt_data))

        names = [e[0] for e in events]
        assert "tool_call_started" in names
        assert "tool_call_result" in names
        assert "text_delta" in names
        result_obj = dict(events)["_result"]["result"]
        assert result_obj.text == "The answer is 42."
        assert len(result_obj.tool_calls) == 1
        assert "42" in result_obj.tool_calls[0]["output"]

        # Verify approval pause when tool is gated
        class _ApprovalLLM:
            def bind_tools(self, _tools: list) -> "_ApprovalLLM":
                return self

            async def astream(self, _messages: list) -> AsyncIterator[AIMessageChunk]:
                yield AIMessageChunk(
                    content="",
                    tool_calls=[
                        {"id": "tc_gate", "name": "calculator", "args": {"expression": "1+1"}}
                    ],
                )

        gated_events: list[tuple[str, dict]] = []
        async for evt_name, evt_data in run_langgraph_agent_stream(
            llm=_ApprovalLLM(),  # type: ignore[arg-type]
            messages=[HumanMessage(content="Run gated")],
            tools=tools,
            ctx=ctx,
            requires_approval_tools={"calculator"},
        ):
            gated_events.append((evt_name, evt_data))

        gated_result = dict(gated_events)["_result"]["result"]
        assert gated_result.pending_approval is not None
        assert gated_result.pending_approval["tool_name"] == "calculator"

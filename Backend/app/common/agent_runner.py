import asyncio
import json
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Annotated, Any, TypedDict

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage, ToolMessage
from langchain_core.tools import StructuredTool
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages

from app.common.exceptions import is_high_demand_error
from app.tools import ToolRuntimeContext

_HIGH_DEMAND_RETRY_DELAYS: tuple[float, ...] = (1.0, 2.2)

# Built-in tools that touch the shared SQLAlchemy AsyncSession (ctx.db).
# Concurrent execution is safe for pure I/O tools; DB-bound tools serialize on a lock.
_DB_BOUND_TOOLS = frozenset(
    {
        "create_file",
        "generate_image",
        "read_memory",
        "update_memory",
        "search_past_chats",
        "read_chat_excerpt",
        "search_knowledge",
    }
)


class _GraphState(TypedDict):
    messages: Annotated[list[BaseMessage], add_messages]
    steps: int


@dataclass
class AgentRunResult:
    text: str = ""
    reasoning: str = ""
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    artifacts: list[dict[str, Any]] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    cached_tokens: int = 0
    reasoning_tokens: int = 0
    pending_approval: dict[str, Any] | None = None
    final_messages: list[BaseMessage] = field(default_factory=list)


def _extract_chunk_parts(chunk: Any) -> tuple[str, str]:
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


async def run_langgraph_agent_stream(
    *,
    llm: BaseChatModel,
    messages: list[BaseMessage],
    tools: list[StructuredTool],
    ctx: ToolRuntimeContext,
    requires_approval_tools: set[str] | None = None,
    max_steps: int = 15,
    retry_delays: tuple[float, ...] = _HIGH_DEMAND_RETRY_DELAYS,
) -> AsyncIterator[tuple[str, dict[str, Any]]]:
    """Stream a LangGraph tool-calling loop yielding (event_name, payload) tuples.

    Emits: thinking_delta, text_delta, tool_call_started, tool_call_result,
    artifact_created, approval_required, and final '_result' summary.
    """
    approval_set = requires_approval_tools or set()
    tool_map = {t.name: t for t in tools}
    bound_llm = llm.bind_tools(tools) if tools and hasattr(llm, "bind_tools") else llm

    result = AgentRunResult()
    event_queue: asyncio.Queue[tuple[str, dict[str, Any]] | None] = asyncio.Queue()
    db_lock = asyncio.Lock()
    emitted_cursor = len(ctx.emitted_artifacts)
    paused_for_approval = False

    def _drain_new_artifacts() -> None:
        nonlocal emitted_cursor
        # Synchronous slice without awaiting avoids duplicate/missed artifact events
        # when multiple tools complete concurrently on the same event loop.
        if len(ctx.emitted_artifacts) > emitted_cursor:
            new_arts = ctx.emitted_artifacts[emitted_cursor:]
            emitted_cursor = len(ctx.emitted_artifacts)
            for art in new_arts:
                result.artifacts.append(art)
                event_queue.put_nowait(("artifact_created", art))

    async def model_node(state: _GraphState) -> dict[str, Any]:
        aggregated: AIMessageChunk | None = None
        step_in = 0
        step_out = 0
        step_cached = 0
        step_reasoning = 0
        max_retries = len(retry_delays)

        for attempt in range(max_retries + 1):
            step_emitted_any = False
            try:
                async for chunk in bound_llm.astream(state["messages"]):
                    if isinstance(chunk, AIMessageChunk):
                        aggregated = chunk if aggregated is None else (aggregated + chunk)
                    thinking_delta, text_delta = _extract_chunk_parts(chunk)
                    if thinking_delta:
                        step_emitted_any = True
                        result.reasoning += thinking_delta
                        event_queue.put_nowait(("thinking_delta", {"delta": thinking_delta}))
                    if text_delta:
                        step_emitted_any = True
                        result.text += text_delta
                        event_queue.put_nowait(("text_delta", {"delta": text_delta}))
                    if getattr(chunk, "tool_calls", None):
                        step_emitted_any = True

                    usage = getattr(chunk, "usage_metadata", None) or {}
                    if usage:
                        step_in = int(usage.get("input_tokens") or step_in)
                        step_out = int(usage.get("output_tokens") or step_out)
                        in_d = usage.get("input_token_details") or {}
                        out_d = usage.get("output_token_details") or {}
                        step_cached = int(in_d.get("cache_read") or step_cached)
                        step_reasoning = int(out_d.get("reasoning") or step_reasoning)
                break
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                if (
                    not step_emitted_any
                    and attempt < max_retries
                    and is_high_demand_error(exc)
                ):
                    next_attempt = attempt + 1
                    aggregated = None
                    step_in = step_out = step_cached = step_reasoning = 0
                    event_queue.put_nowait(
                        (
                            "retry_notice",
                            {
                                "attempt": next_attempt,
                                "max_attempts": max_retries,
                                "reason": "high_demand",
                                "message": (
                                    "Model is experiencing high demand — automatically "
                                    f"resending your request ({next_attempt}/{max_retries})."
                                ),
                            },
                        )
                    )
                    await asyncio.sleep(retry_delays[attempt])
                    continue
                raise

        result.input_tokens += step_in
        result.output_tokens += step_out
        result.cached_tokens += step_cached
        result.reasoning_tokens += step_reasoning

        ai_msg = (
            AIMessage(
                content=aggregated.content,
                tool_calls=getattr(aggregated, "tool_calls", []) or [],
                additional_kwargs=getattr(aggregated, "additional_kwargs", {}) or {},
            )
            if aggregated is not None
            else AIMessage(content="")
        )
        return {"messages": [ai_msg], "steps": state["steps"] + 1}

    async def _run_single_tool(
        idx: int, tc: dict[str, Any]
    ) -> tuple[int, dict[str, Any], ToolMessage]:
        tc_id = str(tc.get("id") or f"call_{len(result.tool_calls) + idx}")
        tc_name = str(tc.get("name") or "")
        tc_args = dict(tc.get("args") or {})

        event_queue.put_nowait(
            ("tool_call_started", {"id": tc_id, "name": tc_name, "args": tc_args})
        )
        t0 = time.monotonic()
        status_val = "completed"
        output_str = ""

        tool_obj = tool_map.get(tc_name)
        if tool_obj is None:
            status_val = "error"
            output_str = json.dumps({"status": "error", "detail": f"Unknown tool '{tc_name}'"})
        else:
            try:
                if tc_name in _DB_BOUND_TOOLS:
                    async with db_lock:
                        raw_out = await tool_obj.ainvoke(tc_args)
                else:
                    raw_out = await tool_obj.ainvoke(tc_args)
                output_str = (
                    raw_out if isinstance(raw_out, str) else json.dumps(raw_out, default=str)
                )
            except Exception as exc:
                status_val = "error"
                output_str = json.dumps({"status": "error", "detail": str(exc)})

        duration_ms = int((time.monotonic() - t0) * 1000)
        tc_record = {
            "id": tc_id,
            "name": tc_name,
            "args": tc_args,
            "status": status_val,
            "output": output_str[:16000],
            "duration_ms": duration_ms,
        }
        event_queue.put_nowait(
            (
                "tool_call_result",
                {
                    "id": tc_id,
                    "name": tc_name,
                    "status": status_val,
                    "output": output_str[:16000],
                    "duration_ms": duration_ms,
                },
            )
        )
        _drain_new_artifacts()

        return (
            idx,
            tc_record,
            ToolMessage(content=output_str, tool_call_id=tc_id, name=tc_name),
        )

    async def tool_node(state: _GraphState) -> dict[str, Any]:
        nonlocal paused_for_approval
        last_msg = state["messages"][-1]
        tool_calls = getattr(last_msg, "tool_calls", []) or []
        tool_messages: list[ToolMessage] = []

        runnable_batch: list[tuple[int, dict[str, Any]]] = []
        approval_tc: tuple[int, dict[str, Any]] | None = None

        for idx, tc in enumerate(tool_calls):
            tc_name = str(tc.get("name") or "")
            if tc_name in approval_set:
                approval_tc = (idx, tc)
                break
            runnable_batch.append((idx, tc))

        if runnable_batch:
            if len(runnable_batch) == 1:
                batch_results = [await _run_single_tool(*runnable_batch[0])]
            else:
                batch_results = list(
                    await asyncio.gather(*(_run_single_tool(i, tc) for i, tc in runnable_batch))
                )
                batch_results.sort(key=lambda item: item[0])
            for _idx, tc_record, tmsg in batch_results:
                result.tool_calls.append(tc_record)
                tool_messages.append(tmsg)

        if approval_tc is not None:
            a_idx, tc = approval_tc
            tc_id = str(tc.get("id") or f"call_{len(result.tool_calls) + a_idx}")
            tc_name = str(tc.get("name") or "")
            tc_args = dict(tc.get("args") or {})
            paused_for_approval = True
            tc_record = {
                "id": tc_id,
                "name": tc_name,
                "args": tc_args,
                "status": "approval_required",
            }
            result.tool_calls.append(tc_record)
            result.pending_approval = {
                "tool_call_id": tc_id,
                "tool_name": tc_name,
                "args": tc_args,
            }
            event_queue.put_nowait(
                ("tool_call_started", {"id": tc_id, "name": tc_name, "args": tc_args})
            )
            event_queue.put_nowait(("approval_required", result.pending_approval))

        return {"messages": tool_messages}

    def should_continue(state: _GraphState) -> str:
        if paused_for_approval or state["steps"] >= max_steps:
            return END
        last = state["messages"][-1]
        if isinstance(last, AIMessage) and getattr(last, "tool_calls", None):
            return "tools"
        return END

    graph = StateGraph(_GraphState)
    graph.add_node("agent", model_node)
    graph.add_node("tools", tool_node)
    graph.add_edge(START, "agent")
    graph.add_conditional_edges("agent", should_continue, {"tools": "tools", END: END})
    graph.add_edge("tools", "agent")
    compiled = graph.compile()

    graph_error: BaseException | None = None

    async def _run_graph() -> None:
        nonlocal graph_error
        try:
            async for state_update in compiled.astream(
                {"messages": messages, "steps": 0}, stream_mode="updates"
            ):
                for node_payload in state_update.values():
                    if isinstance(node_payload, dict) and "messages" in node_payload:
                        result.final_messages.extend(node_payload["messages"])
        except asyncio.CancelledError:
            raise
        except BaseException as exc:
            graph_error = exc
        finally:
            event_queue.put_nowait(None)

    graph_task = asyncio.create_task(_run_graph())
    try:
        while True:
            item = await event_queue.get()
            if item is None:
                break
            yield item
    finally:
        if not graph_task.done():
            graph_task.cancel()
        await asyncio.gather(graph_task, return_exceptions=True)

    if graph_error is not None:
        raise graph_error

    yield ("_result", {"result": result})

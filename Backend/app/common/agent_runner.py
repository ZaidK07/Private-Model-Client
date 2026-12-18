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

from app.tools import ToolRuntimeContext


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
) -> AsyncIterator[tuple[str, dict[str, Any]]]:
    """Stream a LangGraph tool-calling loop yielding (event_name, payload) tuples.

    Emits: thinking_delta, text_delta, tool_call_started, tool_call_result,
    artifact_created, approval_required, and final '_result' summary.
    """
    approval_set = requires_approval_tools or set()
    tool_map = {t.name: t for t in tools}
    bound_llm = llm.bind_tools(tools) if tools and hasattr(llm, "bind_tools") else llm

    result = AgentRunResult()
    event_queue: list[tuple[str, dict[str, Any]]] = []
    paused_for_approval = False

    async def model_node(state: _GraphState) -> dict[str, Any]:
        aggregated: AIMessageChunk | None = None
        step_in = 0
        step_out = 0
        step_cached = 0
        step_reasoning = 0

        async for chunk in bound_llm.astream(state["messages"]):
            if isinstance(chunk, AIMessageChunk):
                aggregated = chunk if aggregated is None else (aggregated + chunk)
            thinking_delta, text_delta = _extract_chunk_parts(chunk)
            if thinking_delta:
                result.reasoning += thinking_delta
                event_queue.append(("thinking_delta", {"delta": thinking_delta}))
            if text_delta:
                result.text += text_delta
                event_queue.append(("text_delta", {"delta": text_delta}))

            usage = getattr(chunk, "usage_metadata", None) or {}
            if usage:
                step_in = int(usage.get("input_tokens") or step_in)
                step_out = int(usage.get("output_tokens") or step_out)
                in_d = usage.get("input_token_details") or {}
                out_d = usage.get("output_token_details") or {}
                step_cached = int(in_d.get("cache_read") or step_cached)
                step_reasoning = int(out_d.get("reasoning") or step_reasoning)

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

    async def tool_node(state: _GraphState) -> dict[str, Any]:
        nonlocal paused_for_approval
        last_msg = state["messages"][-1]
        tool_calls = getattr(last_msg, "tool_calls", []) or []
        tool_messages: list[ToolMessage] = []

        for tc in tool_calls:
            tc_id = str(tc.get("id") or f"call_{len(result.tool_calls)}")
            tc_name = str(tc.get("name") or "")
            tc_args = dict(tc.get("args") or {})

            if tc_name in approval_set:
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
                event_queue.append(
                    ("tool_call_started", {"id": tc_id, "name": tc_name, "args": tc_args})
                )
                event_queue.append(("approval_required", result.pending_approval))
                break

            event_queue.append(
                ("tool_call_started", {"id": tc_id, "name": tc_name, "args": tc_args})
            )
            t0 = time.monotonic()
            artifacts_before = len(ctx.emitted_artifacts)
            status_val = "completed"
            output_str = ""

            tool_obj = tool_map.get(tc_name)
            if tool_obj is None:
                status_val = "error"
                output_str = json.dumps({"status": "error", "detail": f"Unknown tool '{tc_name}'"})
            else:
                try:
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
            result.tool_calls.append(tc_record)
            event_queue.append(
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

            for art in ctx.emitted_artifacts[artifacts_before:]:
                result.artifacts.append(art)
                event_queue.append(("artifact_created", art))

            tool_messages.append(ToolMessage(content=output_str, tool_call_id=tc_id, name=tc_name))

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

    async for state_update in compiled.astream(
        {"messages": messages, "steps": 0}, stream_mode="updates"
    ):
        while event_queue:
            yield event_queue.pop(0)
        for node_payload in state_update.values():
            if isinstance(node_payload, dict) and "messages" in node_payload:
                result.final_messages.extend(node_payload["messages"])

    while event_queue:
        yield event_queue.pop(0)

    yield ("_result", {"result": result})

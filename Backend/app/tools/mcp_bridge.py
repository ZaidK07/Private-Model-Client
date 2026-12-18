import json
import re
from typing import Any

from langchain_core.tools import StructuredTool
from mcp import ClientSession
from mcp.client.sse import sse_client
from mcp.client.streamable_http import streamablehttp_client
from pydantic import BaseModel, Field, create_model

from app.common.ssrf import validate_public_url
from app.modules.mcp.models import McpServerConfig
from app.modules.mcp.service import decrypt_mcp_headers
from app.tools import ToolRuntimeContext

_SLUG_RE = re.compile(r"[^a-zA-Z0-9_]+")


def _slug(name: str) -> str:
    return _SLUG_RE.sub("_", name.strip().lower()).strip("_") or "mcp"


def _build_args_schema(tool_name: str, input_schema: dict[str, Any]) -> type[BaseModel]:
    props = input_schema.get("properties") or {}
    required = set(input_schema.get("required") or [])
    fields: dict[str, Any] = {}
    for prop_name, prop_spec in props.items():
        if not isinstance(prop_spec, dict):
            continue
        desc = str(prop_spec.get("description") or "")
        ptype = prop_spec.get("type", "string")
        py_type: Any = str
        if ptype == "integer":
            py_type = int
        elif ptype == "number":
            py_type = float
        elif ptype == "boolean":
            py_type = bool
        elif ptype == "array":
            py_type = list[Any]
        elif ptype == "object":
            py_type = dict[str, Any]

        if prop_name in required:
            fields[prop_name] = (py_type, Field(description=desc))
        else:
            fields[prop_name] = (py_type | None, Field(default=None, description=desc))

    if not fields:
        fields["arguments_json"] = (
            dict[str, Any] | None,
            Field(default=None, description="Optional JSON arguments for this MCP tool."),
        )
    return create_model(f"McpArgs_{_slug(tool_name)}", **fields)


async def _invoke_remote_mcp_tool(
    server: McpServerConfig,
    ctx: ToolRuntimeContext,
    tool_name: str,
    arguments: dict[str, Any],
) -> str:
    safe_url = await validate_public_url(server.url)
    headers = decrypt_mcp_headers(server, ctx.account_id)
    cleaned_args = {k: v for k, v in arguments.items() if v is not None}
    if (
        "arguments_json" in cleaned_args
        and len(cleaned_args) == 1
        and isinstance(cleaned_args["arguments_json"], dict)
    ):
        cleaned_args = cleaned_args["arguments_json"]

    if server.transport == "sse":
        async with sse_client(safe_url, headers=headers or None) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                res = await session.call_tool(tool_name, cleaned_args)
    else:
        async with streamablehttp_client(safe_url, headers=headers or None) as (read, write, _):
            async with ClientSession(read, write) as session:
                await session.initialize()
                res = await session.call_tool(tool_name, cleaned_args)

    parts = []
    for item in res.content:
        text_val = getattr(item, "text", None)
        if text_val is not None:
            parts.append(text_val)
        else:
            parts.append(
                json.dumps(item.model_dump() if hasattr(item, "model_dump") else str(item))
            )
    return "\n".join(parts)


def build_mcp_tools(
    ctx: ToolRuntimeContext,
    servers: list[McpServerConfig],
) -> tuple[list[StructuredTool], set[str]]:
    """Convert cached tools from enabled MCP servers into LangChain StructuredTools."""
    lc_tools: list[StructuredTool] = []
    approval_names: set[str] = set()

    for srv in servers:
        if not srv.is_enabled:
            continue
        server_slug = _slug(srv.name)
        for tspec in srv.cached_tools_json or []:
            remote_name = str(tspec.get("name") or "")
            if not remote_name:
                continue
            lc_name = f"mcp__{server_slug}__{_slug(remote_name)}"[:64]
            desc = str(tspec.get("description") or f"MCP tool {remote_name} on {srv.name}")
            schema_model = _build_args_schema(lc_name, tspec.get("inputSchema") or {})

            async def _runner(
                _srv: McpServerConfig = srv,
                _remote: str = remote_name,
                **kwargs: Any,
            ) -> str:
                return await _invoke_remote_mcp_tool(_srv, ctx, _remote, kwargs)

            lc_tools.append(
                StructuredTool.from_function(
                    coroutine=_runner,
                    name=lc_name,
                    description=f"[{srv.name}] {desc}",
                    args_schema=schema_model,
                )
            )
            if srv.require_approval:
                approval_names.add(lc_name)

    return lc_tools, approval_names

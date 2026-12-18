import json
from typing import Any
from uuid import UUID

from mcp import ClientSession
from mcp.client.sse import sse_client
from mcp.client.streamable_http import streamablehttp_client
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.crypto import decrypt_secret, encrypt_secret
from app.common.exceptions import ExternalBlockedError, NotFoundError
from app.common.ssrf import validate_public_url
from app.common.tenant import current_account_id
from app.modules.mcp.models import McpServerConfig
from app.modules.mcp.schemas import McpServerCreate, McpServerUpdate


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    return aid


def decrypt_mcp_headers(server: McpServerConfig, account_id: UUID) -> dict[str, str]:
    if not server.encrypted_headers_json:
        return {}
    raw = decrypt_secret(server.encrypted_headers_json, account_id)
    parsed = json.loads(raw)
    return {str(k): str(v) for k, v in parsed.items()} if isinstance(parsed, dict) else {}


async def list_mcp_servers(db: AsyncSession) -> list[McpServerConfig]:
    res = await db.execute(select(McpServerConfig).order_by(McpServerConfig.created_at.desc()))
    return list(res.scalars().all())


async def get_mcp_server(db: AsyncSession, server_id: UUID) -> McpServerConfig:
    res = await db.execute(select(McpServerConfig).where(McpServerConfig.id == server_id))
    row = res.scalar_one_or_none()
    if row is None:
        raise NotFoundError("MCP server configuration not found.")
    return row


async def create_mcp_server(db: AsyncSession, payload: McpServerCreate) -> McpServerConfig:
    aid = _require_account_id()
    safe_url = await validate_public_url(payload.url)
    enc_headers = encrypt_secret(json.dumps(payload.headers), aid) if payload.headers else None
    row = McpServerConfig(
        account_id=aid,
        name=payload.name.strip(),
        transport=payload.transport,
        url=safe_url,
        encrypted_headers_json=enc_headers,
        has_headers=bool(payload.headers),
        is_enabled=payload.is_enabled,
        require_approval=payload.require_approval,
    )
    db.add(row)
    await db.flush()
    await db.refresh(row)
    return row


async def update_mcp_server(
    db: AsyncSession, server_id: UUID, payload: McpServerUpdate
) -> McpServerConfig:
    aid = _require_account_id()
    row = await get_mcp_server(db, server_id)
    updates = payload.model_dump(exclude_unset=True)

    if updates.pop("clear_headers", False):
        row.encrypted_headers_json = None
        row.has_headers = False
        updates.pop("headers", None)
    elif "headers" in updates:
        headers = updates.pop("headers")
        if headers is not None:
            row.encrypted_headers_json = encrypt_secret(json.dumps(headers), aid)
            row.has_headers = bool(headers)

    if "url" in updates and updates["url"]:
        updates["url"] = await validate_public_url(updates["url"])

    for k, v in updates.items():
        setattr(row, k, v)

    await db.flush()
    await db.refresh(row)
    return row


async def delete_mcp_server(db: AsyncSession, server_id: UUID) -> None:
    row = await get_mcp_server(db, server_id)
    await db.delete(row)
    await db.flush()


async def discover_mcp_tools(db: AsyncSession, server_id: UUID) -> McpServerConfig:
    aid = _require_account_id()
    row = await get_mcp_server(db, server_id)
    safe_url = await validate_public_url(row.url)
    headers = decrypt_mcp_headers(row, aid)

    discovered: list[dict[str, Any]] = []
    try:
        if row.transport == "sse":
            async with sse_client(safe_url, headers=headers or None) as (read, write):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    tools_res = await session.list_tools()
        else:
            async with streamablehttp_client(safe_url, headers=headers or None) as (
                read,
                write,
                _,
            ):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    tools_res = await session.list_tools()

        for tool in tools_res.tools:
            discovered.append(
                {
                    "name": tool.name,
                    "description": tool.description or "",
                    "inputSchema": tool.inputSchema or {},
                }
            )
    except Exception as exc:
        raise ExternalBlockedError(f"Failed to connect to MCP server '{row.name}': {exc}") from exc

    row.cached_tools_json = discovered
    await db.flush()
    await db.refresh(row)
    return row

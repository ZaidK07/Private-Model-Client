from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.tenant import bind_tenant_context
from app.modules.accounts.models import Account
from app.modules.chats.models import Chat, Message
from app.modules.knowledge.service import hybrid_search_knowledge, ingest_knowledge_file
from app.modules.mcp.models import McpServerConfig
from app.modules.memory.service import distill_chat_into_memory
from app.modules.providers.models import ProviderConfig
from app.tools import ToolRuntimeContext
from app.tools.mcp_bridge import build_mcp_tools
from app.tools.memory import read_chat_excerpt, search_past_chats


async def _register(client: AsyncClient, email: str) -> str:
    res = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "display_name": email.split("@")[0], "password": "Password123!"},
    )
    assert res.status_code == 201
    return res.json()["access_token"]


async def test_agents_and_mcp_crud_isolation_and_ssrf(client: AsyncClient) -> None:
    tok1 = await _register(client, "agent1@example.com")
    tok2 = await _register(client, "agent2@example.com")

    created_agent = await client.post(
        "/api/v1/agents",
        headers={"Authorization": f"Bearer {tok1}"},
        json={
            "name": "Research Analyst",
            "avatar_emoji": "🔬",
            "system_prompt": "Always verify sources.",
            "enabled_tools": ["web_search", "fetch_webpage", "search_knowledge"],
        },
    )
    assert created_agent.status_code == 201
    agent_id = created_agent.json()["id"]

    # User 2 cannot access User 1's agent
    other_agent = await client.get(
        f"/api/v1/agents/{agent_id}", headers={"Authorization": f"Bearer {tok2}"}
    )
    assert other_agent.status_code == 404

    # MCP blocks SSRF localhost URL
    bad_mcp = await client.post(
        "/api/v1/mcp",
        headers={"Authorization": f"Bearer {tok1}"},
        json={
            "name": "Local Metadata",
            "transport": "streamable_http",
            "url": "http://169.254.169.254/latest",
        },
    )
    assert bad_mcp.status_code == 403

    with patch(
        "app.modules.mcp.service.validate_public_url",
        new_callable=AsyncMock,
        return_value="https://mcp.example.com/sse",
    ):
        good_mcp = await client.post(
            "/api/v1/mcp",
            headers={"Authorization": f"Bearer {tok1}"},
            json={
                "name": "Linear MCP",
                "transport": "sse",
                "url": "https://mcp.example.com/sse",
                "headers": {"Authorization": "Bearer mcp-secret-123"},
                "require_approval": True,
            },
        )
    assert good_mcp.status_code == 201
    assert good_mcp.json()["has_headers"] is True

    # User 2 sees 0 MCP servers
    mcp_list_2 = await client.get("/api/v1/mcp", headers={"Authorization": f"Bearer {tok2}"})
    assert mcp_list_2.status_code == 200 and mcp_list_2.json() == []


async def test_living_memory_distillation_and_chat_recall(db_session: AsyncSession) -> None:
    acc = Account(email="mem@example.com", display_name="Mem", password_hash="x")
    db_session.add(acc)
    await db_session.flush()

    with bind_tenant_context(acc.id):
        prov = ProviderConfig(
            account_id=acc.id,
            provider_type="openai",
            label="Mem OpenAI",
            models_json=["gpt-4o-mini"],
            enabled_models_json=["gpt-4o-mini"],
            is_default=True,
        )
        db_session.add(prov)
        await db_session.flush()

        chat = Chat(account_id=acc.id, title="Postgres Architecture")
        db_session.add(chat)
        await db_session.flush()

        db_session.add_all(
            [
                Message(
                    account_id=acc.id,
                    chat_id=chat.id,
                    role="user",
                    content="We decided to use PostgreSQL with pgvector for hybrid RAG.",
                ),
                Message(
                    account_id=acc.id,
                    chat_id=chat.id,
                    role="assistant",
                    content="Great choice — pgvector + tsvector gives strong RRF recall.",
                ),
            ]
        )
        await db_session.flush()

        class _FakeDistiller:
            async def ainvoke(self, _msgs: list) -> SimpleNamespace:
                return SimpleNamespace(
                    content=(
                        "# PMC Living Memory\n\n## Ongoing Projects & Key Decisions\n"
                        "- Uses PostgreSQL + pgvector for hybrid RAG "
                        f'[chat:{chat.id} | "Postgres Architecture" | 2026-12-18]'
                    ),
                    usage_metadata={"input_tokens": 50, "output_tokens": 25},
                )

        with patch("app.modules.memory.service.build_chat_model", return_value=_FakeDistiller()):
            mem = await distill_chat_into_memory(
                db_session,
                account_id=acc.id,
                chat_id=chat.id,
                fallback_provider=prov,
                fallback_model_id="gpt-4o-mini",
            )
        assert mem is not None
        assert str(chat.id) in mem.content_md

        # Past chat search & excerpt recall
        found = await search_past_chats(db_session, query="pgvector")
        assert len(found["results"]) >= 1
        assert found["results"][0]["chat_id"] == str(chat.id)

        excerpt = await read_chat_excerpt(db_session, chat_id=str(chat.id))
        assert excerpt["status"] == "ok"
        assert len(excerpt["messages"]) == 2


async def test_knowledge_hybrid_search_and_mcp_bridge(db_session: AsyncSession) -> None:
    acc = Account(email="rag@example.com", display_name="RAG", password_hash="x")
    db_session.add(acc)
    await db_session.flush()

    with bind_tenant_context(acc.id):
        with patch(
            "app.modules.files.service.s3_storage.upload_bytes", new_callable=AsyncMock
        ) as up:
            up.return_value = f"accounts/{acc.id}/knowledge/handbook.md"
            doc = await ingest_knowledge_file(
                db_session,
                filename="handbook.md",
                content_type="text/markdown",
                data=(
                    b"# Deployment Guide\n\n"
                    b"PMC backend runs on port 4904 and frontend on port 4905."
                ),
            )
        assert doc.chunk_count == 1
        assert doc.status == "text_only"

        hits = await hybrid_search_knowledge(db_session, query="4904 frontend")
        assert len(hits) == 1
        assert "4904" in hits[0].content

        # MCP bridge wraps cached tools and flags approval
        srv = McpServerConfig(
            account_id=acc.id,
            name="GitHub",
            transport="streamable_http",
            url="https://mcp.example.com/http",
            is_enabled=True,
            require_approval=True,
            cached_tools_json=[
                {
                    "name": "create_issue",
                    "description": "Create a GitHub issue",
                    "inputSchema": {
                        "type": "object",
                        "properties": {"title": {"type": "string", "description": "Issue title"}},
                        "required": ["title"],
                    },
                }
            ],
        )
        db_session.add(srv)
        await db_session.flush()

        ctx = ToolRuntimeContext(account_id=acc.id, db=db_session)
        mcp_tools, approval_names = build_mcp_tools(ctx, [srv])
        assert len(mcp_tools) == 1
        assert mcp_tools[0].name == "mcp__github__create_issue"
        assert mcp_tools[0].name in approval_names
        assert isinstance(UUID(str(srv.id)), UUID)


async def test_primary_agent_exclusivity_isolation_and_new_chat_default(
    client: AsyncClient,
) -> None:
    tok1 = await _register(client, "primary1@example.com")
    tok2 = await _register(client, "primary2@example.com")
    h1 = {"Authorization": f"Bearer {tok1}"}
    h2 = {"Authorization": f"Bearer {tok2}"}

    # Create first primary agent for user 1
    a1 = await client.post(
        "/api/v1/agents",
        headers=h1,
        json={"name": "Primary One", "default_model_id": "gpt-4o", "is_default": True},
    )
    assert a1.status_code == 201
    a1_id = a1.json()["id"]
    assert a1.json()["is_default"] is True

    # Create second primary agent for user 1 -> first must be unset
    a2 = await client.post(
        "/api/v1/agents",
        headers=h1,
        json={"name": "Primary Two", "default_model_id": "gpt-4o-mini", "is_default": True},
    )
    assert a2.status_code == 201
    a2_id = a2.json()["id"]
    assert a2.json()["is_default"] is True

    listed1 = await client.get("/api/v1/agents", headers=h1)
    assert listed1.status_code == 200
    rows1 = listed1.json()
    assert rows1[0]["id"] == a2_id
    assert rows1[0]["is_default"] is True
    assert next(r for r in rows1 if r["id"] == a1_id)["is_default"] is False

    # User 2 sets their own primary agent -> must not affect user 1
    b1 = await client.post(
        "/api/v1/agents",
        headers=h2,
        json={"name": "User2 Primary", "is_default": True},
    )
    assert b1.status_code == 201
    b1_id = b1.json()["id"]
    assert (await client.get(f"/api/v1/agents/{a2_id}", headers=h1)).json()["is_default"] is True

    # PATCH switches primary back to a1
    patched = await client.patch(f"/api/v1/agents/{a1_id}", headers=h1, json={"is_default": True})
    assert patched.status_code == 200
    assert patched.json()["is_default"] is True
    assert (await client.get(f"/api/v1/agents/{a2_id}", headers=h1)).json()["is_default"] is False

    # New chat omitting agent_id uses user 1's primary agent and default_model_id
    chat_auto = await client.post("/api/v1/chats", headers=h1, json={"title": "Auto Primary"})
    assert chat_auto.status_code == 201
    assert chat_auto.json()["agent_id"] == a1_id
    assert chat_auto.json()["model_id"] == "gpt-4o"

    # Explicit null opts out to Default Assistant
    chat_opt_out = await client.post(
        "/api/v1/chats", headers=h1, json={"title": "Plain Chat", "agent_id": None}
    )
    assert chat_opt_out.status_code == 201
    assert chat_opt_out.json()["agent_id"] is None

    # Explicit other agent overrides primary
    chat_explicit = await client.post(
        "/api/v1/chats", headers=h1, json={"title": "Explicit Chat", "agent_id": a2_id}
    )
    assert chat_explicit.status_code == 201
    assert chat_explicit.json()["agent_id"] == a2_id

    # User 2's new chat uses user 2's primary agent
    chat_u2 = await client.post("/api/v1/chats", headers=h2, json={})
    assert chat_u2.status_code == 201
    assert chat_u2.json()["agent_id"] == b1_id

    # Unsetting primary clears it so future chats have agent_id = None
    unset = await client.patch(f"/api/v1/agents/{a1_id}", headers=h1, json={"is_default": False})
    assert unset.status_code == 200 and unset.json()["is_default"] is False
    chat_after_unset = await client.post("/api/v1/chats", headers=h1, json={})
    assert chat_after_unset.status_code == 201
    assert chat_after_unset.json()["agent_id"] is None

from decimal import Decimal
from uuid import uuid4

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.tenant import bind_tenant_context
from app.modules.accounts.models import Account
from app.modules.agents.models import Agent
from app.modules.chats.models import Chat
from app.modules.dashboard.service import get_dashboard_overview
from app.modules.files.models import StoredFile
from app.modules.knowledge.models import KnowledgeDocument
from app.modules.mcp.models import McpServerConfig
from app.modules.memory.models import AccountMemory
from app.modules.providers.models import ProviderConfig
from app.modules.usage.models import ModelPricing, UsageEvent


async def _register(client: AsyncClient, email: str) -> str:
    res = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "display_name": email.split("@")[0], "password": "Password123!"},
    )
    assert res.status_code == 201
    return res.json()["access_token"]


async def test_dashboard_api_empty_and_populated(client: AsyncClient) -> None:
    tok1 = await _register(client, "dash_empty@example.com")
    h1 = {"Authorization": f"Bearer {tok1}"}

    res = await client.get("/api/v1/dashboard?days=30", headers=h1)
    assert res.status_code == 200
    body = res.json()
    assert body["days"] == 30
    assert body["spend"] == {
        "total_requests": 0,
        "total_cost_display": "$0.0000",
        "avg_cost_per_request_display": "$0.00000",
        "models_used_count": 0,
    }
    assert body["tokens"] == {
        "total_tokens": 0,
        "input_tokens": 0,
        "output_tokens": 0,
        "input_share_pct": 50,
        "output_share_pct": 50,
    }
    assert body["conversations"] == {"total_count": 0, "pinned_count": 0, "agents_count": 0}
    assert body["infrastructure"] == {
        "enabled_models_count": 0,
        "active_providers_count": 0,
        "knowledge_docs_count": 0,
        "mcp_servers_count": 0,
    }
    assert body["memory"] == {"version_label": "Ready", "citation_count": 0}
    assert body["daily_activity"] == []
    assert body["recent_chats"] == []
    assert body["top_models"] == []
    assert body["agents"] == []
    assert body["recent_activity"] == []

    # Create a pinned chat, an agent, and update memory via HTTP
    c = await client.post("/api/v1/chats", headers=h1, json={"title": "Main Thread"})
    assert c.status_code == 201
    await client.patch(f"/api/v1/chats/{c.json()['id']}", headers=h1, json={"is_pinned": True})
    a = await client.post(
        "/api/v1/agents", headers=h1, json={"name": "Coder", "is_default": True}
    )
    assert a.status_code == 201
    cid = uuid4()
    mem = await client.put(
        "/api/v1/memory",
        headers=h1,
        json={"content_md": f'# Mem\n- Decision [chat:{cid} | "Main Thread"]'},
    )
    assert mem.status_code == 200

    res_pop = await client.get("/api/v1/dashboard?days=7", headers=h1)
    assert res_pop.status_code == 200
    d = res_pop.json()
    assert d["days"] == 7
    assert d["conversations"] == {"total_count": 1, "pinned_count": 1, "agents_count": 1}
    assert d["recent_chats"][0]["title"] == "Main Thread"
    assert d["recent_chats"][0]["is_pinned"] is True
    assert d["agents"][0]["name"] == "Coder"
    assert d["agents"][0]["is_default"] is True
    assert d["agents"][0]["tools_label"] == "All"
    assert d["memory"]["citation_count"] == 1
    assert d["memory"]["version_label"].startswith("v")


async def test_dashboard_aggregates_and_tenant_isolation(db_session: AsyncSession) -> None:
    acc1 = Account(email="dash1@example.com", display_name="D1", password_hash="x")
    acc2 = Account(email="dash2@example.com", display_name="D2", password_hash="x")
    db_session.add_all([acc1, acc2])
    await db_session.flush()

    with bind_tenant_context(acc1.id):
        db_session.add_all(
            [
                ProviderConfig(
                    account_id=acc1.id,
                    provider_type="openai",
                    label="OpenAI",
                    models_json=["gpt-4o", "gpt-4o-mini", "gpt-4.1"],
                    enabled_models_json=["gpt-4o", "gpt-4o-mini"],
                    model_display_names_json={"gpt-4o": "OpenAI: GPT-4o Flagship"},
                    is_enabled=True,
                ),
                ProviderConfig(
                    account_id=acc1.id,
                    provider_type="anthropic",
                    label="Disabled",
                    models_json=["claude-sonnet-4-20250514"],
                    enabled_models_json=[],
                    is_enabled=False,
                ),
            ]
        )
        db_session.add_all(
            [
                Chat(account_id=acc1.id, title="Pinned One", is_pinned=True),
                Chat(account_id=acc1.id, title="Pinned Two", is_pinned=True),
                Chat(account_id=acc1.id, title="Archived", is_archived=True),
                *[Chat(account_id=acc1.id, title=f"Thread {i}") for i in range(5)],
            ]
        )
        db_session.add_all(
            [
                Agent(
                    account_id=acc1.id,
                    name="Secondary",
                    enabled_tools_json=["web_search", "fetch_webpage"],
                    is_default=False,
                ),
                Agent(
                    account_id=acc1.id,
                    name="Primary",
                    enabled_tools_json=None,
                    is_default=True,
                ),
            ]
        )
        cid1, cid2 = uuid4(), uuid4()
        db_session.add(
            AccountMemory(
                account_id=acc1.id,
                agent_id=None,
                version=4,
                content_md=(
                    f'# Memory\n- Fact A [chat:{cid1} | "One"]\n'
                    f'- Fact B [chat:{cid2} | "Two"]\n- Invalid [chat:not-a-uuid]'
                ),
            )
        )
        sf = StoredFile(
            account_id=acc1.id,
            filename="doc.md",
            content_type="text/markdown",
            size_bytes=10,
            s3_key="k/doc.md",
            checksum_sha256="abc",
        )
        db_session.add(sf)
        await db_session.flush()
        db_session.add(
            KnowledgeDocument(
                account_id=acc1.id,
                stored_file_id=sf.id,
                title="Doc",
                chunk_count=1,
            )
        )
        db_session.add(
            McpServerConfig(
                account_id=acc1.id,
                name="MCP 1",
                transport="sse",
                url="https://mcp.example.com/sse",
            )
        )
        db_session.add(
            ModelPricing(
                account_id=acc1.id,
                model_id="gpt-4o",
                input_per_1m_usd=Decimal("2.000000"),
                output_per_1m_usd=Decimal("10.000000"),
            )
        )
        db_session.add_all(
            [
                UsageEvent(
                    account_id=acc1.id,
                    provider_type="openai",
                    model_id="gpt-4o",
                    call_type="chat",
                    input_tokens=600,
                    output_tokens=400,
                    latency_ms=420,
                    estimated_cost_usd=Decimal("0.005200"),
                ),
                UsageEvent(
                    account_id=acc1.id,
                    provider_type="anthropic",
                    model_id="claude-sonnet-4-20250514",
                    call_type="chat",
                    input_tokens=100,
                    output_tokens=100,
                    latency_ms=300,
                    estimated_cost_usd=Decimal("0.000000"),
                ),
            ]
        )
        await db_session.flush()

        d = await get_dashboard_overview(db_session, days=30)

    assert d.spend.total_requests == 2
    assert d.spend.models_used_count == 2
    assert d.spend.total_cost_display == "$0.0052"
    assert d.spend.avg_cost_per_request_display == "$0.00260"

    assert d.tokens.total_tokens == 1200
    assert d.tokens.input_tokens == 700
    assert d.tokens.output_tokens == 500
    assert d.tokens.input_share_pct == 58
    assert d.tokens.output_share_pct == 42

    assert d.conversations.total_count == 7
    assert d.conversations.pinned_count == 2
    assert d.conversations.agents_count == 2

    assert d.infrastructure.enabled_models_count == 2
    assert d.infrastructure.active_providers_count == 1
    assert d.infrastructure.knowledge_docs_count == 1
    assert d.infrastructure.mcp_servers_count == 1

    assert d.memory.version_label == "v4"
    assert d.memory.citation_count == 2

    assert len(d.recent_chats) == 6
    assert d.recent_chats[0].is_pinned is True
    assert all(c.title != "Archived" for c in d.recent_chats)

    assert d.agents[0].name == "Primary"
    assert d.agents[0].is_default is True
    assert d.agents[0].tools_label == "All"
    assert d.agents[1].tools_label == "2"

    assert d.top_models[0].model_id == "gpt-4o"
    assert d.top_models[0].display_name == "GPT-4o Flagship"
    assert d.top_models[0].bar_pct == 100
    assert d.top_models[1].display_name == "Claude Sonnet 4"
    assert len(d.recent_activity) == 2
    assert len(d.daily_activity) == 1
    assert d.daily_activity[0].bar_pct == 100

    # Account 2 sees nothing from account 1
    with bind_tenant_context(acc2.id):
        d2 = await get_dashboard_overview(db_session, days=30)

    assert d2.conversations.total_count == 0
    assert d2.spend.total_requests == 0
    assert d2.memory.version_label == "Ready"
    assert d2.memory.citation_count == 0

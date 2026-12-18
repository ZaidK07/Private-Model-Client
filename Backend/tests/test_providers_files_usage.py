from unittest.mock import AsyncMock, patch
from uuid import UUID

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.tenant import bind_tenant_context
from app.modules.accounts.models import Account
from app.modules.usage.service import (
    estimate_token_cost_usd,
    get_usage_summary,
    record_usage_event,
)


async def _register(client: AsyncClient, email: str) -> tuple[str, UUID]:
    res = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "display_name": email.split("@")[0], "password": "Password123!"},
    )
    assert res.status_code == 201
    body = res.json()
    return body["access_token"], UUID(body["account"]["id"])


async def test_providers_encrypted_and_isolated(client: AsyncClient) -> None:
    tok1, _ = await _register(client, "prov1@example.com")
    tok2, _ = await _register(client, "prov2@example.com")

    created = await client.post(
        "/api/v1/providers",
        headers={"Authorization": f"Bearer {tok1}"},
        json={
            "provider_type": "openai",
            "label": "Primary OpenAI",
            "api_key": "sk-test-secret-1234567890",
            "is_default": True,
        },
    )
    assert created.status_code == 201
    prov = created.json()
    assert prov["has_api_key"] is True
    assert "1234567890" not in (prov["key_preview"] or "")
    assert "gpt-4o" in prov["models"]

    # Second tenant cannot see or delete first tenant's provider
    list2 = await client.get("/api/v1/providers", headers={"Authorization": f"Bearer {tok2}"})
    assert list2.status_code == 200
    assert list2.json() == []

    del2 = await client.delete(
        f"/api/v1/providers/{prov['id']}",
        headers={"Authorization": f"Bearer {tok2}"},
    )
    assert del2.status_code == 404


async def test_tool_settings_and_file_upload_isolated(client: AsyncClient) -> None:
    tok1, _ = await _register(client, "files1@example.com")
    tok2, _ = await _register(client, "files2@example.com")

    # Tool settings default to duckduckgo and mask search key
    ts = await client.get(
        "/api/v1/providers/tool-settings", headers={"Authorization": f"Bearer {tok1}"}
    )
    assert ts.status_code == 200
    assert ts.json()["search_provider"] == "duckduckgo"

    updated = await client.put(
        "/api/v1/providers/tool-settings",
        headers={"Authorization": f"Bearer {tok1}"},
        json={"search_provider": "tavily", "search_api_key": "tvly-abc123456789"},
    )
    assert updated.status_code == 200
    assert updated.json()["search_provider"] == "tavily"
    assert updated.json()["has_search_api_key"] is True
    assert "abc123456789" not in (updated.json()["search_key_preview"] or "")

    # Upload file mocked against private S3
    with patch("app.modules.files.service.s3_storage.upload_bytes", new_callable=AsyncMock) as up:
        up.return_value = "accounts/test/upload/file.txt"
        resp = await client.post(
            "/api/v1/files/upload",
            headers={"Authorization": f"Bearer {tok1}"},
            files={"file": ("notes.txt", b"hello private s3", "text/plain")},
        )
    assert resp.status_code == 201
    file_id = resp.json()["id"]

    # Second tenant cannot fetch first tenant's file
    other_get = await client.get(
        f"/api/v1/files/{file_id}", headers={"Authorization": f"Bearer {tok2}"}
    )
    assert other_get.status_code == 404


async def test_usage_ledger_and_summary(client: AsyncClient, db_session: AsyncSession) -> None:
    tok1, _ = await _register(client, "usage1@example.com")
    res = await client.get(
        "/api/v1/usage/summary?days=30", headers={"Authorization": f"Bearer {tok1}"}
    )
    assert res.status_code == 200
    assert res.json()["total_requests"] == 0

    acc = Account(email="ledger@example.com", display_name="Ledger", password_hash="x")
    db_session.add(acc)
    await db_session.flush()

    assert float(estimate_token_cost_usd("gpt-4o", 1_000_000, 1_000_000)) == 12.5

    with bind_tenant_context(acc.id):
        await record_usage_event(
            db_session,
            provider_type="openai",
            model_id="gpt-4o",
            call_type="chat",
            input_tokens=1000,
            output_tokens=500,
            latency_ms=420,
        )
        summary = await get_usage_summary(db_session, days=30)
        assert summary.total_requests == 1
        assert summary.total_input_tokens == 1000
        assert summary.total_output_tokens == 500
        assert float(summary.total_cost_usd) > 0

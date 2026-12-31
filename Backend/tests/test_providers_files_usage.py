from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.tenant import bind_tenant_context
from app.modules.accounts.models import Account
from app.modules.deep_research.models import ResearchJob
from app.modules.usage.service import (
    calculate_token_cost_usd,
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
    # By default no models are enabled until the user selects them
    assert prov["enabled_models"] == []
    assert prov["active_models"] == []

    # Second tenant cannot see or delete first tenant's provider
    list2 = await client.get("/api/v1/providers", headers={"Authorization": f"Bearer {tok2}"})
    assert list2.status_code == 200
    assert list2.json() == []

    del2 = await client.delete(
        f"/api/v1/providers/{prov['id']}",
        headers={"Authorization": f"Bearer {tok2}"},
    )
    assert del2.status_code == 404


async def test_provider_edit_key_override_custom_enabled_and_default_model(
    client: AsyncClient,
) -> None:
    tok1, _ = await _register(client, "provedit@example.com")
    created = await client.post(
        "/api/v1/providers",
        headers={"Authorization": f"Bearer {tok1}"},
        json={
            "provider_type": "openai",
            "label": "Work OpenAI",
            "api_key": "sk-original-secret-key-9999",
        },
    )
    assert created.status_code == 201
    prov = created.json()
    orig_preview = prov["key_preview"]

    # Editing without api_key (or blank api_key) preserves existing encrypted key
    patched = await client.patch(
        f"/api/v1/providers/{prov['id']}",
        headers={"Authorization": f"Bearer {tok1}"},
        json={
            "label": "Work OpenAI Updated",
            "api_key": "   ",
            "custom_models": ["gpt-4.1-special", "ft:gpt-4o-mini:org"],
            "enabled_models": ["gpt-4o-mini", "gpt-4.1-special"],
            "default_model": "gpt-4o-mini",
        },
    )
    assert patched.status_code == 200
    body = patched.json()
    assert body["label"] == "Work OpenAI Updated"
    assert body["key_preview"] == orig_preview
    assert body["custom_models"] == ["gpt-4.1-special", "ft:gpt-4o-mini:org"]
    assert body["enabled_models"] == ["gpt-4o-mini", "gpt-4.1-special"]
    assert body["default_model"] == "gpt-4o-mini"
    # Default model appears first in active_models, filtered strictly to enabled_models
    assert body["active_models"] == ["gpt-4o-mini", "gpt-4.1-special"]

    # Supplying a new api_key rotates the key preview, and empty enabled_models disables all
    rotated = await client.patch(
        f"/api/v1/providers/{prov['id']}",
        headers={"Authorization": f"Bearer {tok1}"},
        json={"api_key": "sk-rotated-brandnew-7777", "enabled_models": []},
    )
    assert rotated.status_code == 200
    assert rotated.json()["key_preview"] != orig_preview
    assert rotated.json()["enabled_models"] == []
    assert rotated.json()["active_models"] == []


async def test_google_genai_retry_patch_strips_max_retries_for_non_gemini_slug() -> None:
    from types import SimpleNamespace

    import langchain_google_genai.chat_models as cm

    import app.common.llm  # noqa: F401 - ensures monkeypatch is registered

    captured_kwargs: dict[str, object] = {}

    async def fake_stream_generate_content(**kwargs: object) -> str:
        captured_kwargs.update(kwargs)
        return "ok"

    result = await cm._achat_with_retry(
        fake_stream_generate_content,
        request=SimpleNamespace(model="models/antigravity-preview-05-2026"),
        max_retries=6,
        timeout=10.0,
    )
    assert result == "ok"
    assert "max_retries" not in captured_kwargs
    assert captured_kwargs.get("timeout") == 10.0


async def test_google_genai_thought_signature_roundtrip_and_error_formatting() -> None:
    import langchain_google_genai.chat_models as cm
    from google.ai.generativelanguage_v1beta.types import Candidate, Content, FunctionCall, Part
    from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

    from app.common.exceptions import format_provider_error

    sig_bytes = b"\x0a\x20signed-thought-payload"
    cand = Candidate(
        content=Content(
            role="model",
            parts=[
                Part(
                    function_call=FunctionCall(name="web_search", args={"query": "zaid"}),
                    thought_signature=sig_bytes,
                )
            ],
        )
    )
    chunk1 = cm._parse_response_candidate(cand, streaming=True)
    cand2 = Candidate(
        content=Content(
            role="model",
            parts=[
                Part(
                    function_call=FunctionCall(name="web_extract", args={"url": "https://a.com"}),
                    thought_signature=b"sig-two",
                )
            ],
        )
    )
    chunk2 = cm._parse_response_candidate(cand2, streaming=True)
    merged = chunk1 + chunk2

    ai_msg = AIMessage(
        content="",
        tool_calls=[
            {"id": "call_1", "name": "web_search", "args": {"query": "zaid"}},
            {"id": "call_2", "name": "web_extract", "args": {"url": "https://a.com"}},
        ],
        additional_kwargs=merged.additional_kwargs,
    )
    history = [
        HumanMessage(content="Who?"),
        ai_msg,
        ToolMessage(content="ok", tool_call_id="call_1", name="web_search"),
        ToolMessage(content="ok", tool_call_id="call_2", name="web_extract"),
    ]
    _, contents = cm._parse_chat_history(history)
    model_parts = [c.parts for c in contents if c.role == "model"][0]
    assert model_parts[0].thought_signature == sig_bytes
    assert model_parts[1].thought_signature == b"sig-two"

    # Legacy/DB-resumed AIMessage without saved signature gets official bypass marker
    resumed_ai = AIMessage(
        content="",
        tool_calls=[{"id": "call_3", "name": "web_search", "args": {"query": "legacy"}}],
    )
    _, resumed_contents = cm._parse_chat_history(
        [
            HumanMessage(content="hi"),
            resumed_ai,
            ToolMessage(content="ok", tool_call_id="call_3", name="web_search"),
        ]
    )
    resumed_parts = [c.parts for c in resumed_contents if c.role == "model"][0]
    assert resumed_parts[0].thought_signature == b"skip_thought_signature_validator"

    long_gemini_err = RuntimeError(
        "Invalid argument provided to Gemini: 400 Request contains an invalid argument. "
        "Please refer to https://ai.google.dev/docs/errors for more details."
    )
    msg = format_provider_error(long_gemini_err)
    assert "https://" not in msg
    assert len(msg) <= 150
    assert "Invalid argument provided to Gemini" not in msg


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

    from decimal import Decimal

    # Cached tokens are ignored (billed at standard input rate) and reasoning is not double-counted
    assert (
        float(
            calculate_token_cost_usd(
                input_tokens=1_000_000,
                output_tokens=1_000_000,
                reasoning_tokens=400_000,
                input_per_1m_usd=Decimal("2.50"),
                output_per_1m_usd=Decimal("10.00"),
            )
        )
        == 12.5
    )

    # If a provider reports reasoning > output_tokens, reasoning is billed as output
    assert (
        float(
            calculate_token_cost_usd(
                input_tokens=0,
                output_tokens=0,
                reasoning_tokens=500_000,
                input_per_1m_usd=Decimal("2.00"),
                output_per_1m_usd=Decimal("8.00"),
            )
        )
        == 4.0
    )

    acc = Account(email="ledger@example.com", display_name="Ledger", password_hash="x")
    db_session.add(acc)
    await db_session.flush()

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
        assert summary.unpriced_models_count == 1
        assert float(summary.total_cost_usd) == 0.0


async def test_model_pricing_fetch_manual_recalc_and_isolation(client: AsyncClient) -> None:
    tok1, acc1_id = await _register(client, "pricing1@example.com")
    tok2, _ = await _register(client, "pricing2@example.com")

    # Configure a provider for tenant 1 so the pricing parser LLM can resolve
    p_res = await client.post(
        "/api/v1/providers",
        headers={"Authorization": f"Bearer {tok1}"},
        json={
            "provider_type": "openai",
            "label": "OpenAI",
            "api_key": "sk-test-pricing-12345",
            "is_default": True,
        },
    )
    assert p_res.status_code == 201

    # Seed historical usage events and a deep research job via DB override
    from app.common.db import get_db
    from app.main import app

    db_gen = app.dependency_overrides[get_db]()
    db = await anext(db_gen)
    try:
        with bind_tenant_context(acc1_id):
            await record_usage_event(
                db,
                provider_type="openai",
                model_id="gpt-4o",
                call_type="chat",
                input_tokens=100_000,
                output_tokens=50_000,
                cached_tokens=40_000,
                reasoning_tokens=10_000,
                latency_ms=500,
            )
            job = ResearchJob(
                account_id=acc1_id,
                title="Test Job",
                prompt="Test",
                reader_provider_type="openai",
                reader_model_id="gpt-4o",
                writer_provider_type="openai",
                writer_model_id="gpt-4o",
                reader_input_tokens=200_000,
                reader_output_tokens=100_000,
                writer_input_tokens=100_000,
                writer_output_tokens=50_000,
            )
            db.add(job)
            await db.commit()
    finally:
        await db.close()

    # Mock web search and LLM parser response
    fake_search = {
        "provider": "duckduckgo",
        "query": "OpenAI gpt-4o API pricing",
        "results": [
            {
                "title": "OpenAI API Pricing",
                "url": "https://openai.com/api/pricing/",
                "snippet": (
                    "GPT-4o costs $2.50 per 1M input tokens and $10.00 per 1M output tokens."
                ),
            }
        ],
    }
    fake_llm_resp = MagicMock()
    fake_llm_resp.content = (
        '{"found": true, "input_per_1m_usd": 2.50, "output_per_1m_usd": 10.00, '
        '"source_url": "https://openai.com/api/pricing/", "source_note": "Standard API pricing"}'
    )
    fake_llm_resp.usage_metadata = {"input_tokens": 120, "output_tokens": 40}
    fake_llm = MagicMock()
    fake_llm.ainvoke = AsyncMock(return_value=fake_llm_resp)

    with (
        patch("app.modules.usage.service.run_web_search", new_callable=AsyncMock) as mock_search,
        patch("app.modules.usage.service.build_chat_model", return_value=fake_llm),
    ):
        mock_search.return_value = fake_search
        fetch_res = await client.post(
            "/api/v1/usage/pricing/fetch",
            headers={"Authorization": f"Bearer {tok1}"},
            json={"model_id": "gpt-4o", "provider_type": "openai"},
        )

    assert fetch_res.status_code == 200
    body = fetch_res.json()
    assert body["status"] == "updated"
    assert float(body["pricing"]["input_per_1m_usd"]) == 2.5
    assert float(body["pricing"]["output_per_1m_usd"]) == 10.0
    assert body["updated_events"] >= 1
    assert body["updated_jobs"] == 1

    # Recalculated summary: 100k*2.5/1M + 50k*10/1M = 0.75 plus tiny parser LLM call
    sum_res = await client.get(
        "/api/v1/usage/summary?days=30", headers={"Authorization": f"Bearer {tok1}"}
    )
    assert sum_res.status_code == 200
    summary = sum_res.json()
    assert summary["unpriced_models_count"] == 0
    assert (
        abs(float(summary["total_cost_usd"]) - (0.75 + (120 * 2.5 + 40 * 10.0) / 1_000_000)) < 1e-5
    )

    # Check deep research job cost was recalculated (300k*2.5/1M + 150k*10/1M = 0.75 + 1.50 = 2.25)
    jobs_res = await client.get(
        "/api/v1/deep-research/jobs", headers={"Authorization": f"Bearer {tok1}"}
    )
    assert jobs_res.status_code == 200
    assert float(jobs_res.json()[0]["estimated_cost_usd"]) == 2.25

    # Tenant 2 cannot see tenant 1's stored pricing
    t2_prices = await client.get(
        "/api/v1/usage/pricing", headers={"Authorization": f"Bearer {tok2}"}
    )
    assert t2_prices.status_code == 200
    assert t2_prices.json() == []

    # Manual update recalculates history again
    put_res = await client.put(
        "/api/v1/usage/pricing",
        headers={"Authorization": f"Bearer {tok1}"},
        json={
            "model_id": "gpt-4o",
            "input_per_1m_usd": 5.0,
            "output_per_1m_usd": 20.0,
            "source_note": "Manual test",
        },
    )
    assert put_res.status_code == 200
    assert put_res.json()["pricing"]["source"] == "manual"
    jobs_res2 = await client.get(
        "/api/v1/deep-research/jobs", headers={"Authorization": f"Bearer {tok1}"}
    )
    assert float(jobs_res2.json()[0]["estimated_cost_usd"]) == 4.5

    # Clearing price resets historical costs back to 0
    del_res = await client.delete(
        "/api/v1/usage/pricing?model_id=gpt-4o",
        headers={"Authorization": f"Bearer {tok1}"},
    )
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True
    jobs_res3 = await client.get(
        "/api/v1/deep-research/jobs", headers={"Authorization": f"Bearer {tok1}"}
    )
    assert float(jobs_res3.json()[0]["estimated_cost_usd"]) == 0.0

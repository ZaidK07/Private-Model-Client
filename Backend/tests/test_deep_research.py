import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.common.db import Base
from app.common.tenant import bind_tenant_context
from app.modules.accounts.models import Account
from app.modules.deep_research.models import ResearchJob, ResearchLog, ResearchSource
from app.modules.deep_research.pipeline import (
    audit_citations,
    extract_report_summary,
    parse_json_object,
    recover_stuck_jobs,
    run_planning_job,
    run_research_pipeline,
    sanitize_log_details,
)
from app.modules.deep_research.schemas import ResearchBlueprint, ResearchJobCreate
from app.modules.deep_research.service import create_job, retry_job, start_job
from app.modules.providers.models import ProviderConfig
from app.modules.usage.models import UsageEvent


class _FakeLLM:
    def __init__(self, responses: list[str | Exception]) -> None:
        self._responses = list(responses)
        self.calls: int = 0

    async def ainvoke(self, _messages: object) -> SimpleNamespace:
        self.calls += 1
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return SimpleNamespace(
            content=item,
            usage_metadata={"input_tokens": 120, "output_tokens": 60},
        )


def test_pure_helpers() -> None:
    cleaned = sanitize_log_details(
        {
            "api_key": "sk-secret",
            "nested": {"authorization": "Bearer abc"},
            "html": "x" * 2000,
            "ok": 42,
        }
    )
    assert cleaned is not None
    assert cleaned["api_key"] == "[REDACTED]"
    assert cleaned["nested"]["authorization"] == "[REDACTED]"
    assert cleaned["html"].endswith("[truncated]")
    assert cleaned["ok"] == 42

    parsed = parse_json_object('```json\n{"a": 1, "b": "hi"}\n```')
    assert parsed == {"a": 1, "b": "hi"}

    audit = audit_citations("Facts from [S1], [S3], and hallucinated [S9].", {"S1", "S2", "S3"})
    assert audit == {
        "total_sources": 3,
        "cited_codes": ["S1", "S3"],
        "invalid_codes": ["S9"],
        "uncited_codes": ["S2"],
    }

    summary = extract_report_summary("# Title\n\n## Executive Summary\nFirst clean line here.\n")
    assert summary == "First clean line here."


async def _register_and_auth(client: AsyncClient, email: str) -> tuple[dict[str, str], str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "StrongPassword!123", "display_name": email.split("@")[0]},
    )
    assert resp.status_code == 201
    data = resp.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["account"]["id"]


@pytest.mark.asyncio
async def test_deep_research_api_and_tenant_isolation(client: AsyncClient) -> None:
    headers_a, _ = await _register_and_auth(client, "dr-a@example.com")
    headers_b, _ = await _register_and_auth(client, "dr-b@example.com")

    # Create provider for Account A
    prov_resp = await client.post(
        "/api/v1/providers",
        headers=headers_a,
        json={
            "provider_type": "openai",
            "label": "OpenAI Test",
            "api_key": "sk-test-1234",
            "models": ["gpt-4o-mini", "gpt-4o"],
            "enabled_models": ["gpt-4o-mini", "gpt-4o"],
        },
    )
    assert prov_resp.status_code == 201
    pid = prov_resp.json()["id"]

    # Unconfigured settings block job creation
    blocked = await client.post(
        "/api/v1/deep-research/jobs",
        headers=headers_a,
        json={"prompt": "Compare vector DBs for multi-tenant SaaS."},
    )
    assert blocked.status_code == 422

    # Save 2-model settings
    save_set = await client.put(
        "/api/v1/deep-research/settings",
        headers=headers_a,
        json={
            "reader_provider_id": pid,
            "reader_model_id": "gpt-4o-mini",
            "writer_provider_id": pid,
            "writer_model_id": "gpt-4o",
            "max_gap_rounds": 2,
            "max_sources_per_round": 6,
            "max_total_sources": 12,
            "max_item_retries": 2,
            "fetch_concurrency": 2,
            "max_page_chars": 12000,
        },
    )
    assert save_set.status_code == 200
    assert save_set.json()["is_configured"] is True

    # Account B sees empty unconfigured settings
    set_b = await client.get("/api/v1/deep-research/settings", headers=headers_b)
    assert set_b.status_code == 200
    assert set_b.json()["is_configured"] is False

    # Create job for A (mock background planning task)
    with patch("app.modules.deep_research.service.spawn_planning_task") as mock_spawn:
        create_resp = await client.post(
            "/api/v1/deep-research/jobs",
            headers=headers_a,
            json={"prompt": "Analyze pgvector vs Qdrant in 2026.", "title": "Vector Comparison"},
        )
        assert create_resp.status_code == 201
        job_id = create_resp.json()["id"]
        assert mock_spawn.called

    # Account B cannot access A's job or logs
    assert (await client.get(f"/api/v1/deep-research/jobs/{job_id}", headers=headers_b)).status_code == 404
    logs_b = await client.get("/api/v1/deep-research/logs", headers=headers_b)
    assert logs_b.status_code == 200
    assert logs_b.json()["total"] == 0

    # Account A sees planning log
    logs_a = await client.get(f"/api/v1/deep-research/logs?job_id={job_id}", headers=headers_a)
    assert logs_a.status_code == 200
    assert logs_a.json()["total"] >= 1


@pytest.mark.asyncio
async def test_pipeline_end_to_end_gap_loop_skip_error_retry_and_recovery() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(
        bind=engine, class_=AsyncSession, expire_on_commit=False, autoflush=False
    )

    # Seed account & provider
    async with session_factory() as db:
        acc = Account(
            email="runner@example.com",
            display_name="Runner",
            password_hash="hashed",
            is_active=True,
        )
        db.add(acc)
        await db.flush()
        account_id: UUID = acc.id
        with bind_tenant_context(account_id):
            prov = ProviderConfig(
                account_id=account_id,
                provider_type="openai",
                label="Mock OpenAI",
                encrypted_api_key="",
                is_enabled=True,
                models_json=["reader-m", "writer-m"],
                enabled_models_json=["reader-m", "writer-m"],
            )
            db.add(prov)
            await db.flush()
            from app.modules.deep_research.models import DeepResearchSettings

            db.add(
                DeepResearchSettings(
                    account_id=account_id,
                    reader_provider_id=prov.id,
                    reader_model_id="reader-m",
                    writer_provider_id=prov.id,
                    writer_model_id="writer-m",
                    max_gap_rounds=1,
                    max_sources_per_round=4,
                    max_total_sources=6,
                    max_item_retries=2,
                    fetch_concurrency=2,
                    max_page_chars=8000,
                )
            )
            await db.commit()

            job_detail = await create_job(
                db,
                ResearchJobCreate(prompt="Compare SQLite vs DuckDB for embedded analytics."),
                launch_async=False,
            )
            job_id = job_detail.id

    blueprint_json = json.dumps(
        {
            "title": "SQLite vs DuckDB",
            "objective": "Compare OLTP and OLAP performance.",
            "sections": [
                {"id": "sec-1", "heading": "Architecture", "description": "Row vs columnar", "key_questions": []}
            ],
            "initial_queries": ["sqlite vs duckdb architecture"],
            "notes": "Focus on embedded analytics.",
        }
    )
    reader_notes_1 = json.dumps(
        {
            "relevance_score": 0.9,
            "notes": [
                {
                    "claim": "DuckDB uses columnar vectorized execution.",
                    "quote": "columnar vectorized query execution engine",
                    "date": "2025-05-01",
                    "section_hint": "Architecture",
                    "relevance": 0.95,
                }
            ],
        }
    )
    reader_notes_2 = json.dumps(
        {
            "relevance_score": 0.85,
            "notes": [
                {
                    "claim": "SQLite excels at low-latency row-oriented OLTP.",
                    "quote": "row-oriented transactional database",
                    "date": "2025-04-01",
                    "section_hint": "Architecture",
                    "relevance": 0.9,
                }
            ],
        }
    )
    gap_check_round_0 = json.dumps(
        {
            "reasoning": "Need direct SQLite OLTP vs DuckDB OLAP benchmarks.",
            "missing_areas": ["Benchmarks"],
            "follow_up_queries": ["duckdb vs sqlite benchmarks"],
        }
    )
    final_report = (
        "# SQLite vs DuckDB\n\n"
        "DuckDB uses columnar vectorized execution [S1]. "
        "SQLite excels at low-latency OLTP [S3].\n"
    )

    writer_llm = _FakeLLM(
        [
            blueprint_json,      # Planning
            gap_check_round_0,   # Stage 3a triggers 1 callback round
            RuntimeError("Writer rate limited"),  # First Stage 3b attempt #1 fails
            RuntimeError("Writer rate limited"),  # First Stage 3b attempt #2 fails -> job errors at 'writing'
            final_report,        # Retry resumes directly at 'writing' and succeeds!
        ]
    )
    reader_llm = _FakeLLM([reader_notes_1, reader_notes_2])

    def _fake_build_chat_model(_provider: object, *, model_id: str, **_kwargs: object) -> _FakeLLM:
        return reader_llm if model_id == "reader-m" else writer_llm

    async def _fake_search(_ctx: object, *, query: str, max_results: int = 8) -> dict:
        if "architecture" in query:
            return {
                "provider": "mock",
                "results": [
                    {"title": "DuckDB Docs", "url": "https://duckdb.org/arch", "snippet": "DuckDB arch"},
                    {"title": "Broken Site", "url": "https://broken.example/404", "snippet": "short"},
                ],
            }
        return {
            "provider": "mock",
            "results": [
                {"title": "SQLite Docs", "url": "https://sqlite.org/oltp", "snippet": "SQLite OLTP"},
            ],
        }

    async def _fake_extract(_ctx: object, *, url: str, max_chars: int = 12000) -> dict:
        if "broken.example" in url:
            raise TimeoutError("Connection timed out")
        return {"status": "ok", "title": url, "content": f"Detailed facts from {url}" * 20}

    with (
        patch("app.modules.deep_research.pipeline.build_chat_model", side_effect=_fake_build_chat_model),
        patch("app.modules.deep_research.pipeline.run_web_search", side_effect=_fake_search) as search_mock,
        patch("app.modules.deep_research.pipeline.extract_url_content", side_effect=_fake_extract) as extract_mock,
    ):
        # 1) Planning
        await run_planning_job(job_id, account_id, session_factory)

        async with session_factory() as db:
            with bind_tenant_context(account_id):
                await start_job(db, job_id, launch_async=False)

        # 2) Run pipeline -> S2 fails/skips, S1 & S3 succeed, 1 gap loop runs, writing errors
        await run_research_pipeline(job_id, account_id, session_factory)

        async with session_factory() as db:
            with bind_tenant_context(account_id):
                job = (await db.execute(select(ResearchJob).where(ResearchJob.id == job_id))).scalar_one()
                assert job.status == "errored"
                assert job.checkpoint_stage == "writing"
                assert job.gap_round == 1

                sources = list(
                    (await db.execute(select(ResearchSource).where(ResearchSource.job_id == job_id))).scalars().all()
                )
                status_by_code = {s.citation_code: s.status for s in sources}
                assert status_by_code["S1"] == "filtered"
                assert status_by_code["S2"] == "failed"  # skipped without crashing job
                assert status_by_code["S3"] == "filtered"

                searches_before_retry = search_mock.call_count
                extracts_before_retry = extract_mock.call_count

                await retry_job(db, job_id, launch_async=False)

        # 3) Resume from 'writing' checkpoint -> does NOT redo search or extract!
        await run_research_pipeline(job_id, account_id, session_factory)

        assert search_mock.call_count == searches_before_retry
        assert extract_mock.call_count == extracts_before_retry

    async with session_factory() as db:
        with bind_tenant_context(account_id):
            job = (await db.execute(select(ResearchJob).where(ResearchJob.id == job_id))).scalar_one()
            assert job.status == "completed"
            assert job.checkpoint_stage == "completed"
            assert job.citation_audit_json is not None
            assert job.citation_audit_json["cited_codes"] == ["S1", "S3"]
            assert job.citation_audit_json["invalid_codes"] == []
            assert job.reader_input_tokens > 0
            assert job.writer_input_tokens > 0

            usage_types = {
                u.call_type
                for u in (await db.execute(select(UsageEvent))).scalars().all()
            }
            assert {"deep_research_plan", "deep_research_reader", "deep_research_gap_check", "deep_research_writer"}.issubset(
                usage_types
            )

            # Test startup stuck-job recovery
            job.status = "collecting"
            job.checkpoint_stage = "collecting"
            await db.commit()

    recovered = await recover_stuck_jobs(session_factory)
    assert recovered == 1
    async with session_factory() as db:
        with bind_tenant_context(account_id):
            job = (await db.execute(select(ResearchJob).where(ResearchJob.id == job_id))).scalar_one()
            assert job.status == "errored"
            assert job.checkpoint_stage == "collecting"
            assert "restarted" in (job.error_message or "").lower()
            err_logs = list(
                (await db.execute(select(ResearchLog).where(ResearchLog.level == "warning"))).scalars().all()
            )
            assert any("recovered" in l.message.lower() for l in err_logs)

    await engine.dispose()

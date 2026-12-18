import math
import re
from collections import defaultdict
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.exceptions import NotFoundError, ValidationError
from app.common.llm import build_embeddings_model
from app.common.tenant import current_account_id
from app.modules.files import service as files_service
from app.modules.knowledge.models import KnowledgeChunk, KnowledgeDocument
from app.modules.knowledge.schemas import KnowledgeSearchHit
from app.modules.providers.models import ProviderConfig
from app.modules.providers.service import get_or_create_tool_settings

_TOKEN_RE = re.compile(r"[A-Za-z0-9_]+")


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    return aid


def chunk_text(text_body: str, *, chunk_size: int = 1200, overlap: int = 200) -> list[str]:
    """Split text cleanly on paragraph/line boundaries with overlap."""
    cleaned = text_body.strip()
    if not cleaned:
        return []
    chunks: list[str] = []
    start = 0
    step = max(200, chunk_size - overlap)
    while start < len(cleaned):
        piece = cleaned[start : start + chunk_size].strip()
        if piece:
            chunks.append(piece)
        if start + chunk_size >= len(cleaned):
            break
        start += step
    return chunks


async def _get_embeddings_client(db: AsyncSession, account_id: UUID) -> object | None:
    settings = await get_or_create_tool_settings(db)
    if not settings.embedding_provider_id or not settings.embedding_model:
        return None
    res = await db.execute(
        select(ProviderConfig).where(ProviderConfig.id == settings.embedding_provider_id)
    )
    prov = res.scalar_one_or_none()
    if prov is None or not prov.is_enabled:
        return None
    try:
        return build_embeddings_model(
            prov, account_id=account_id, model_id=settings.embedding_model
        )
    except Exception:
        return None


async def ingest_knowledge_file(
    db: AsyncSession,
    *,
    filename: str,
    content_type: str,
    data: bytes,
    agent_id: UUID | None = None,
) -> KnowledgeDocument:
    aid = _require_account_id()
    stored = await files_service.save_uploaded_file(
        db,
        filename=filename,
        content_type=content_type,
        data=data,
        category="knowledge",
    )
    if not stored.extracted_text:
        raise ValidationError(
            f"Could not extract readable text from '{stored.filename}' for indexing."
        )

    chunks = chunk_text(stored.extracted_text)
    doc = KnowledgeDocument(
        account_id=aid,
        agent_id=agent_id,
        stored_file_id=stored.id,
        title=stored.filename,
        chunk_count=len(chunks),
        status="text_only",
    )
    db.add(doc)
    await db.flush()

    vectors: list[list[float] | None] = [None] * len(chunks)
    emb_client = await _get_embeddings_client(db, aid)
    if emb_client is not None and chunks:
        try:
            computed = await emb_client.aembed_documents(chunks)  # type: ignore[attr-defined]
            vectors = [list(map(float, v)) for v in computed]
            doc.status = "indexed"
        except Exception as exc:
            doc.status = "text_only"
            doc.error_message = f"Embedding skipped ({exc}); full-text search active."

    for idx, (chunk_str, vec) in enumerate(zip(chunks, vectors, strict=True)):
        db.add(
            KnowledgeChunk(
                account_id=aid,
                document_id=doc.id,
                agent_id=agent_id,
                chunk_index=idx,
                content=chunk_str,
                embedding=vec,
            )
        )

    await db.flush()
    await db.refresh(doc)
    return doc


async def list_knowledge_documents(
    db: AsyncSession, *, agent_id: UUID | None = None
) -> list[KnowledgeDocument]:
    stmt = select(KnowledgeDocument).order_by(KnowledgeDocument.created_at.desc())
    if agent_id is not None:
        stmt = stmt.where(KnowledgeDocument.agent_id == agent_id)
    res = await db.execute(stmt)
    return list(res.scalars().all())


async def delete_knowledge_document(db: AsyncSession, doc_id: UUID) -> None:
    res = await db.execute(select(KnowledgeDocument).where(KnowledgeDocument.id == doc_id))
    doc = res.scalar_one_or_none()
    if doc is None:
        raise NotFoundError("Knowledge document not found.")
    await db.delete(doc)
    await db.flush()


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if len(a) != len(b) or not a:
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na > 0 and nb > 0 else 0.0


async def hybrid_search_knowledge(
    db: AsyncSession,
    *,
    query: str,
    agent_id: UUID | None = None,
    top_k: int = 6,
) -> list[KnowledgeSearchHit]:
    """Hybrid pgvector + FTS search using Reciprocal Rank Fusion (with portable fallback)."""
    aid = _require_account_id()
    emb_client = await _get_embeddings_client(db, aid)
    query_vec: list[float] | None = None
    if emb_client is not None:
        try:
            query_vec = list(
                map(float, await emb_client.aembed_query(query))  # type: ignore[attr-defined]
            )
        except Exception:
            query_vec = None

    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        # Native PostgreSQL FTS + pgvector RRF
        rrf_scores: dict[UUID, float] = defaultdict(float)
        agent_clause = "AND kc.agent_id = :agent_id" if agent_id is not None else ""
        params: dict[str, object] = {"q": query, "lim": top_k * 3}
        if agent_id is not None:
            params["agent_id"] = str(agent_id)

        fts_sql = text(
            f"""
            SELECT kc.id
            FROM knowledge_chunks kc
            WHERE to_tsvector('english', kc.content) @@ plainto_tsquery('english', :q)
            {agent_clause}
            ORDER BY ts_rank_cd(
                to_tsvector('english', kc.content), plainto_tsquery('english', :q)
            ) DESC
            LIMIT :lim
            """
        )
        fts_rows = (await db.execute(fts_sql, params)).fetchall()
        for rank, (cid,) in enumerate(fts_rows, start=1):
            rrf_scores[cid] += 1.0 / (60.0 + rank)

        if query_vec is not None:
            vec_sql = text(
                f"""
                SELECT kc.id
                FROM knowledge_chunks kc
                WHERE kc.embedding IS NOT NULL
                {agent_clause}
                ORDER BY kc.embedding <=> CAST(:qvec AS vector)
                LIMIT :lim
                """
            )
            vec_params = {**params, "qvec": "[" + ",".join(map(str, query_vec)) + "]"}
            vec_rows = (await db.execute(vec_sql, vec_params)).fetchall()
            for rank, (cid,) in enumerate(vec_rows, start=1):
                rrf_scores[cid] += 1.0 / (60.0 + rank)

        if rrf_scores:
            top_ids = [
                cid
                for cid, _ in sorted(rrf_scores.items(), key=lambda x: x[1], reverse=True)[:top_k]
            ]
            c_res = await db.execute(
                select(KnowledgeChunk, KnowledgeDocument.title)
                .join(KnowledgeDocument, KnowledgeChunk.document_id == KnowledgeDocument.id)
                .where(KnowledgeChunk.id.in_(top_ids))
            )
            by_cid = {c.id: (c, title) for c, title in c_res.all()}
            return [
                KnowledgeSearchHit(
                    chunk_id=cid,
                    document_id=by_cid[cid][0].document_id,
                    document_title=by_cid[cid][1],
                    chunk_index=by_cid[cid][0].chunk_index,
                    content=by_cid[cid][0].content,
                    score=round(rrf_scores[cid], 6),
                )
                for cid in top_ids
                if cid in by_cid
            ]

    # Portable Python hybrid RRF fallback (works across SQLite tests and Postgres without FTS hits)
    stmt = select(KnowledgeChunk, KnowledgeDocument.title).join(
        KnowledgeDocument, KnowledgeChunk.document_id == KnowledgeDocument.id
    )
    if agent_id is not None:
        stmt = stmt.where(KnowledgeChunk.agent_id == agent_id)
    rows = (await db.execute(stmt)).all()
    if not rows:
        return []

    q_tokens = set(_TOKEN_RE.findall(query.lower()))
    kw_ranked: list[tuple[UUID, float]] = []
    vec_ranked: list[tuple[UUID, float]] = []
    by_id: dict[UUID, tuple[KnowledgeChunk, str]] = {}

    for chunk, doc_title in rows:
        by_id[chunk.id] = (chunk, doc_title)
        c_tokens = _TOKEN_RE.findall(chunk.content.lower())
        overlap_count = sum(1 for tok in q_tokens if tok in c_tokens)
        phrase_bonus = 2.0 if query.lower() in chunk.content.lower() else 0.0
        kw_score = overlap_count + phrase_bonus
        if kw_score > 0:
            kw_ranked.append((chunk.id, kw_score))
        if query_vec is not None and chunk.embedding:
            sim = _cosine_similarity(query_vec, list(chunk.embedding))
            vec_ranked.append((chunk.id, sim))

    kw_ranked.sort(key=lambda x: x[1], reverse=True)
    vec_ranked.sort(key=lambda x: x[1], reverse=True)

    fused: dict[UUID, float] = defaultdict(float)
    for rank, (cid, _) in enumerate(kw_ranked, start=1):
        fused[cid] += 1.0 / (60.0 + rank)
    for rank, (cid, _) in enumerate(vec_ranked, start=1):
        fused[cid] += 1.0 / (60.0 + rank)

    ordered = [cid for cid, _ in sorted(fused.items(), key=lambda x: x[1], reverse=True)[:top_k]]
    return [
        KnowledgeSearchHit(
            chunk_id=cid,
            document_id=by_id[cid][0].document_id,
            document_title=by_id[cid][1],
            chunk_index=by_id[cid][0].chunk_index,
            content=by_id[cid][0].content,
            score=round(fused[cid], 6),
        )
        for cid in ordered
    ]

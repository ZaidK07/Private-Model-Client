import asyncio
import re
from typing import Any
from urllib.parse import parse_qs, urlparse

import arxiv
import httpx
import wikipediaapi
from youtube_transcript_api import YouTubeTranscriptApi


def _extract_youtube_video_id(url_or_id: str) -> str | None:
    cleaned = url_or_id.strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", cleaned):
        return cleaned
    parsed = urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if "youtu.be" in host:
        return parsed.path.strip("/").split("/")[0] or None
    if "youtube.com" in host:
        if parsed.path == "/watch":
            return parse_qs(parsed.query).get("v", [None])[0]
        parts = [p for p in parsed.path.split("/") if p]
        if len(parts) >= 2 and parts[0] in {"shorts", "embed", "live"}:
            return parts[1]
    return None


def _fetch_yt_transcript_sync(video_id: str, languages: list[str]) -> dict[str, Any]:
    api = YouTubeTranscriptApi()
    transcript = api.fetch(video_id, languages=languages)
    snippets = [
        {
            "start": round(float(s.start), 2),
            "duration": round(float(s.duration), 2),
            "text": s.text,
        }
        for s in transcript
    ]
    full_text = " ".join(s["text"] for s in snippets)
    return {"snippets": snippets[:400], "full_text": full_text[:40000]}


async def get_youtube_transcript(
    *, url_or_id: str, languages: list[str] | None = None
) -> dict[str, Any]:
    """Fetch YouTube video metadata and full transcript."""
    video_id = _extract_youtube_video_id(url_or_id)
    if not video_id:
        return {"status": "error", "detail": "Invalid YouTube URL or video ID."}

    langs = languages or ["en", "en-US", "en-GB"]
    meta: dict[str, Any] = {
        "video_id": video_id,
        "url": f"https://www.youtube.com/watch?v={video_id}",
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            oembed = await client.get(
                "https://www.youtube.com/oembed",
                params={"url": meta["url"], "format": "json"},
            )
            if oembed.status_code == 200:
                info = oembed.json()
                meta["title"] = info.get("title")
                meta["author"] = info.get("author_name")
    except Exception:
        pass

    try:
        transcript_data = await asyncio.to_thread(_fetch_yt_transcript_sync, video_id, langs)
        return {"status": "ok", **meta, **transcript_data}
    except Exception as exc:
        return {"status": "error", **meta, "detail": f"Transcript unavailable: {exc}"}


def _wikipedia_sync(query: str, lang: str) -> dict[str, Any]:
    wiki = wikipediaapi.Wikipedia(user_agent="PMC-Client/0.1 (open-source)", language=lang)
    page = wiki.page(query)
    if not page.exists():
        return {"status": "not_found", "query": query}
    return {
        "status": "ok",
        "title": page.title,
        "url": page.fullurl,
        "summary": page.summary[:6000],
        "sections": [s.title for s in page.sections[:20]],
    }


async def lookup_wikipedia(*, query: str, language: str = "en") -> dict[str, Any]:
    """Look up a Wikipedia article summary and URL."""
    return await asyncio.to_thread(_wikipedia_sync, query, language)


def _arxiv_sync(query: str, max_results: int) -> list[dict[str, Any]]:
    search = arxiv.Search(
        query=query,
        max_results=max(1, min(max_results, 10)),
        sort_by=arxiv.SortCriterion.Relevance,
    )
    client = arxiv.Client()
    results: list[dict[str, Any]] = []
    for r in client.results(search):
        results.append(
            {
                "title": r.title,
                "authors": [a.name for a in r.authors[:8]],
                "published": r.published.isoformat() if r.published else None,
                "summary": r.summary[:2000],
                "entry_id": r.entry_id,
                "pdf_url": r.pdf_url,
            }
        )
    return results


async def search_arxiv(*, query: str, max_results: int = 5) -> dict[str, Any]:
    """Search arXiv academic preprints and return abstracts and PDF links."""
    items = await asyncio.to_thread(_arxiv_sync, query, max_results)
    return {"query": query, "results": items}

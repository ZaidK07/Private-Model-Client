import asyncio
from typing import Any

import httpx
from ddgs import DDGS

from app.common.crypto import decrypt_secret
from app.common.ssrf import validate_public_url
from app.tools import ToolRuntimeContext


def _ddg_search_sync(query: str, max_results: int) -> list[dict[str, Any]]:
    with DDGS() as ddgs:
        raw = list(ddgs.text(query, max_results=max_results))
    return [
        {
            "title": str(item.get("title") or ""),
            "url": str(item.get("href") or item.get("link") or ""),
            "snippet": str(item.get("body") or item.get("snippet") or ""),
            "source": "duckduckgo",
        }
        for item in raw
        if item.get("href") or item.get("link")
    ]


async def _search_tavily(query: str, api_key: str, max_results: int) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://api.tavily.com/search",
            json={"api_key": api_key, "query": query, "max_results": max_results},
        )
        resp.raise_for_status()
        data = resp.json()
    return [
        {
            "title": r.get("title", ""),
            "url": r.get("url", ""),
            "snippet": r.get("content", ""),
            "source": "tavily",
        }
        for r in data.get("results", [])
    ]


async def _search_brave(query: str, api_key: str, max_results: int) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            "https://api.search.brave.com/res/v1/web/search",
            headers={"X-Subscription-Token": api_key, "Accept": "application/json"},
            params={"q": query, "count": max_results},
        )
        resp.raise_for_status()
        data = resp.json()
    return [
        {
            "title": r.get("title", ""),
            "url": r.get("url", ""),
            "snippet": r.get("description", ""),
            "source": "brave",
        }
        for r in data.get("web", {}).get("results", [])
    ]


async def _search_serper(query: str, api_key: str, max_results: int) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://google.serper.dev/search",
            headers={"X-API-KEY": api_key, "Content-Type": "application/json"},
            json={"q": query, "num": max_results},
        )
        resp.raise_for_status()
        data = resp.json()
    return [
        {
            "title": r.get("title", ""),
            "url": r.get("link", ""),
            "snippet": r.get("snippet", ""),
            "source": "serper",
        }
        for r in data.get("organic", [])
    ]


async def _search_exa(query: str, api_key: str, max_results: int) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://api.exa.ai/search",
            headers={"x-api-key": api_key, "Content-Type": "application/json"},
            json={"query": query, "numResults": max_results, "contents": {"highlights": True}},
        )
        resp.raise_for_status()
        data = resp.json()
    return [
        {
            "title": r.get("title", ""),
            "url": r.get("url", ""),
            "snippet": " ".join(r.get("highlights", [])) or r.get("text", "")[:400],
            "source": "exa",
        }
        for r in data.get("results", [])
    ]


async def _search_searxng(query: str, base_url: str, max_results: int) -> list[dict[str, Any]]:
    safe_base = await validate_public_url(base_url.rstrip("/"))
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            f"{safe_base}/search",
            params={"q": query, "format": "json"},
        )
        resp.raise_for_status()
        data = resp.json()
    return [
        {
            "title": r.get("title", ""),
            "url": r.get("url", ""),
            "snippet": r.get("content", ""),
            "source": "searxng",
        }
        for r in data.get("results", [])[:max_results]
    ]


async def run_web_search(
    ctx: ToolRuntimeContext,
    *,
    query: str,
    max_results: int = 8,
) -> dict[str, Any]:
    """Search the web using configured BYOK provider with automatic DuckDuckGo fallback."""
    capped = max(1, min(max_results, 15))
    settings = ctx.tool_settings
    provider = settings.search_provider if settings else "duckduckgo"
    fallback_note: str | None = None

    try:
        if settings and provider != "duckduckgo":
            if provider == "searxng" and settings.searxng_url:
                results = await _search_searxng(query, settings.searxng_url, capped)
                return {"provider": "searxng", "query": query, "results": results}
            if settings.encrypted_search_api_key:
                key = decrypt_secret(settings.encrypted_search_api_key, ctx.account_id)
                if provider == "tavily":
                    return {
                        "provider": "tavily",
                        "query": query,
                        "results": await _search_tavily(query, key, capped),
                    }
                if provider == "brave":
                    return {
                        "provider": "brave",
                        "query": query,
                        "results": await _search_brave(query, key, capped),
                    }
                if provider == "serper":
                    return {
                        "provider": "serper",
                        "query": query,
                        "results": await _search_serper(query, key, capped),
                    }
                if provider == "exa":
                    return {
                        "provider": "exa",
                        "query": query,
                        "results": await _search_exa(query, key, capped),
                    }
    except Exception as exc:
        fallback_note = f"Configured provider '{provider}' failed ({exc}); fell back to DuckDuckGo."

    results = await asyncio.to_thread(_ddg_search_sync, query, capped)
    payload: dict[str, Any] = {
        "provider": "duckduckgo",
        "query": query,
        "results": results,
    }
    if fallback_note:
        payload["note"] = fallback_note
    return payload

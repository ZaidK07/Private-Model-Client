import json
import re
import time
from typing import Any
from urllib.parse import urljoin
from uuid import UUID

import httpx
import trafilatura
from bs4 import BeautifulSoup
from markdownify import markdownify as html_to_md
from readability import Document as ReadabilityDocument

from app.common.crypto import decrypt_secret
from app.common.exceptions import ForbiddenError, ValidationError
from app.common.parsing import extract_text_from_bytes
from app.common.ssrf import validate_public_url
from app.config import get_settings
from app.tools import ToolRuntimeContext

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}

_BLOCK_PATTERNS = (
    "verify you are human",
    "checking your browser",
    "attention required! | cloudflare",
    "cf-browser-verification",
    "please enable cookies",
    "access denied",
    "captcha",
)

_SPA_SHELL_PATTERNS = (
    'id="root"></div>',
    'id="app"></div>',
    'id="__next"></div>',
    "enable javascript to run this app",
    "javascript is required",
)

# Short-lived per-account page cache: (account_id, url) -> (expires_monotonic, full_markdown, meta)
_PAGE_CACHE: dict[tuple[UUID, str], tuple[float, str, dict[str, Any]]] = {}
_CACHE_TTL_SECONDS = 900
_DEFAULT_SLICE_CHARS = 12_000


def _cache_put(account_id: UUID, url: str, markdown: str, meta: dict[str, Any]) -> None:
    now = time.monotonic()
    # Prune expired entries opportunistically
    expired = [k for k, (exp, _, _) in _PAGE_CACHE.items() if exp < now]
    for k in expired:
        _PAGE_CACHE.pop(k, None)
    _PAGE_CACHE[(account_id, url)] = (now + _CACHE_TTL_SECONDS, markdown, meta)


def _cache_get(account_id: UUID, url: str) -> tuple[str, dict[str, Any]] | None:
    entry = _PAGE_CACHE.get((account_id, url))
    if not entry:
        return None
    exp, md, meta = entry
    if exp < time.monotonic():
        _PAGE_CACHE.pop((account_id, url), None)
        return None
    return md, meta


def _extract_html_metadata(html: str, base_url: str) -> dict[str, Any]:
    soup = BeautifulSoup(html, "lxml")
    title = soup.title.string.strip() if soup.title and soup.title.string else ""
    meta: dict[str, Any] = {"title": title}

    for prop, key in (
        ("og:title", "og_title"),
        ("og:description", "description"),
        ("description", "description"),
        ("author", "author"),
        ("article:published_time", "published_at"),
    ):
        tag = soup.find("meta", attrs={"property": prop}) or soup.find("meta", attrs={"name": prop})
        if tag and tag.get("content"):
            meta.setdefault(key, str(tag["content"]).strip())

    canonical = soup.find("link", attrs={"rel": "canonical"})
    if canonical and canonical.get("href"):
        meta["canonical_url"] = urljoin(base_url, str(canonical["href"]))

    # Extract JSON-LD summaries if present
    ld_texts: list[str] = []
    for script in soup.find_all("script", attrs={"type": "application/ld+json"}):
        raw = (script.string or "").strip()
        if raw:
            try:
                parsed = json.loads(raw)
                ld_texts.append(json.dumps(parsed, ensure_ascii=False)[:1500])
            except Exception:
                pass
    if ld_texts:
        meta["structured_data_preview"] = ld_texts[:2]

    if not meta.get("title") and meta.get("og_title"):
        meta["title"] = meta["og_title"]
    return meta


def _html_to_clean_markdown(html: str, url: str) -> str:
    """Extract highest-signal readable Markdown from HTML using a multi-parser cascade."""
    candidates: list[str] = []

    try:
        traf = trafilatura.extract(
            html,
            url=url,
            output_format="markdown",
            include_tables=True,
            include_links=True,
            include_formatting=True,
            favor_recall=True,
        )
        if traf and traf.strip():
            candidates.append(traf.strip())
    except Exception:
        pass

    try:
        doc = ReadabilityDocument(html)
        summary_html = doc.summary(html_partial=True)
        md = html_to_md(summary_html, heading_style="ATX", strip=["script", "style", "noscript"])
        md = re.sub(r"\n{3,}", "\n\n", md).strip()
        if md:
            candidates.append(md)
    except Exception:
        pass

    try:
        soup = BeautifulSoup(html, "lxml")
        for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "aside"]):
            tag.decompose()
        main_node = soup.find("main") or soup.find("article") or soup.body or soup
        md = html_to_md(str(main_node), heading_style="ATX")
        md = re.sub(r"\n{3,}", "\n\n", md).strip()
        if md:
            candidates.append(md)
    except Exception:
        pass

    if not candidates:
        return ""
    # Prefer the richest clean candidate (trafilatura wins on tie/near-tie for cleanliness).
    best = max(candidates, key=lambda c: len(c))
    if candidates and len(candidates[0]) >= len(best) * 0.72:
        return candidates[0]
    return best


def _looks_blocked_or_empty(status_code: int, html: str, extracted_md: str) -> tuple[bool, bool]:
    """Return (needs_browser_escalation, looks_explicitly_gated)."""
    low_html = html.lower()
    low_md = extracted_md.lower()
    explicit_gate = status_code in {401, 403, 429} or any(
        p in low_html or p in low_md for p in _BLOCK_PATTERNS
    )
    spa_shell = any(p in low_html for p in _SPA_SHELL_PATTERNS)
    too_short = len(extracted_md.strip()) < 280
    needs_escalation = explicit_gate or spa_shell or too_short or status_code >= 400
    return needs_escalation, explicit_gate


async def _fetch_http_with_ssrf_redirects(
    url: str, *, timeout: float
) -> tuple[int, str, str, bytes]:
    """Fetch URL with HTTP/2 and SSRF validation on every redirect hop."""
    current_url = await validate_public_url(url)
    async with httpx.AsyncClient(
        http2=True, timeout=timeout, headers=_BROWSER_HEADERS, follow_redirects=False
    ) as client:
        for _ in range(6):
            resp = await client.get(current_url)
            if resp.status_code in {301, 302, 303, 307, 308} and resp.headers.get("location"):
                next_url = urljoin(current_url, resp.headers["location"])
                current_url = await validate_public_url(next_url)
                continue
            ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
            return resp.status_code, str(resp.url), ctype, resp.content
    raise ValidationError("Too many HTTP redirects while fetching page.")


async def _fetch_with_playwright(url: str, *, timeout_ms: int = 25000) -> tuple[int, str, str]:
    """Render page in headless Playwright Chromium with SSRF route guard."""
    from playwright.async_api import async_playwright

    safe_url = await validate_public_url(url)
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            context = await browser.new_context(
                user_agent=_BROWSER_HEADERS["User-Agent"],
                viewport={"width": 1366, "height": 900},
            )
            page = await context.new_page()

            async def _ssrf_route_guard(route: Any) -> None:
                req_url = route.request.url
                if req_url.startswith(("http://", "https://")):
                    try:
                        await validate_public_url(req_url)
                    except (ForbiddenError, ValidationError):
                        await route.abort()
                        return
                await route.continue_()

            await page.route("**/*", _ssrf_route_guard)
            response = await page.goto(safe_url, wait_until="domcontentloaded", timeout=timeout_ms)
            try:
                await page.wait_for_load_state("networkidle", timeout=6000)
            except Exception:
                pass
            # Scroll to trigger lazy-loaded sections
            try:
                await page.evaluate("window.scrollTo(0, document.body.scrollHeight * 0.6)")
                await page.wait_for_timeout(800)
            except Exception:
                pass

            rendered_html = await page.content()
            inner_text = ""
            try:
                inner_text = await page.inner_text("body")
            except Exception:
                pass
            status_code = response.status if response else 200
            final_url = page.url
            return status_code, final_url, rendered_html + "\n<!--PMC_INNER_TEXT-->" + inner_text
        finally:
            await browser.close()


async def _fetch_with_pro_extractor(ctx: ToolRuntimeContext, url: str) -> tuple[str, str] | None:
    """Optional Stage 3 fallback using user-configured Jina Reader or Firecrawl."""
    settings = ctx.tool_settings
    if (
        not settings
        or not settings.pro_extractor_provider
        or not settings.encrypted_extractor_api_key
    ):
        return None
    key = decrypt_secret(settings.encrypted_extractor_api_key, ctx.account_id)
    prov = settings.pro_extractor_provider

    async with httpx.AsyncClient(timeout=30.0) as client:
        if prov == "jina":
            resp = await client.get(
                f"https://r.jina.ai/{url}",
                headers={"Authorization": f"Bearer {key}", "Accept": "text/markdown"},
            )
            if resp.status_code == 200 and len(resp.text.strip()) > 150:
                return resp.text.strip(), "jina_reader"
        elif prov == "firecrawl":
            resp = await client.post(
                "https://api.firecrawl.dev/v1/scrape",
                headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                json={"url": url, "formats": ["markdown"]},
            )
            if resp.status_code == 200:
                md = str(resp.json().get("data", {}).get("markdown") or "").strip()
                if len(md) > 150:
                    return md, "firecrawl"
    return None


async def extract_url_content(
    ctx: ToolRuntimeContext,
    *,
    url: str,
    offset: int = 0,
    max_chars: int = _DEFAULT_SLICE_CHARS,
) -> dict[str, Any]:
    """Multi-stage ultra-reliable webpage & document extraction pipeline."""
    safe_url = await validate_public_url(url)
    settings = get_settings()

    cached = _cache_get(ctx.account_id, safe_url)
    if cached is not None:
        full_md, meta = cached
        slice_text = full_md[offset : offset + max_chars]
        return {
            **meta,
            "url": safe_url,
            "cached": True,
            "total_chars": len(full_md),
            "offset": offset,
            "returned_chars": len(slice_text),
            "has_more": offset + len(slice_text) < len(full_md),
            "content": slice_text,
        }

    # Stage 1: Fast HTTP/2 + MIME routing
    status_code, final_url, content_type, raw_bytes = await _fetch_http_with_ssrf_redirects(
        safe_url, timeout=float(settings.web_fetch_timeout_seconds)
    )

    # Non-HTML document targets (PDF, DOCX, CSV, JSON, plain text, etc.)
    if content_type and "html" not in content_type and "xhtml" not in content_type:
        doc_text = extract_text_from_bytes(
            raw_bytes, filename=final_url.split("/")[-1] or "document", content_type=content_type
        )
        if doc_text:
            meta = {
                "status": "ok",
                "stage": "http_document_parser",
                "content_type": content_type,
                "status_code": status_code,
                "final_url": final_url,
            }
            _cache_put(ctx.account_id, safe_url, doc_text, meta)
            return {
                **meta,
                "url": safe_url,
                "total_chars": len(doc_text),
                "offset": offset,
                "returned_chars": min(max_chars, len(doc_text[offset:])),
                "has_more": offset + max_chars < len(doc_text),
                "content": doc_text[offset : offset + max_chars],
            }

    html_text = raw_bytes.decode("utf-8", errors="replace")
    meta = _extract_html_metadata(html_text, final_url)
    extracted_md = _html_to_clean_markdown(html_text, final_url)
    stage = "http_trafilatura_readability"

    needs_escalation, explicit_gate = _looks_blocked_or_empty(status_code, html_text, extracted_md)

    # Stage 2: Automatic Playwright Headless Chromium escalation
    if needs_escalation and settings.playwright_enabled:
        try:
            pw_status, pw_url, pw_payload = await _fetch_with_playwright(
                safe_url, timeout_ms=settings.web_fetch_timeout_seconds * 1000
            )
            pw_html, _, pw_inner = pw_payload.partition("\n<!--PMC_INNER_TEXT-->")
            pw_meta = _extract_html_metadata(pw_html, pw_url)
            pw_md = _html_to_clean_markdown(pw_html, pw_url)
            if len(pw_inner.strip()) > len(pw_md) * 1.3 and len(pw_md) < 400:
                pw_md = pw_inner.strip()

            if len(pw_md) > len(extracted_md):
                extracted_md = pw_md
                meta.update({k: v for k, v in pw_meta.items() if v})
                final_url = pw_url
                status_code = pw_status
                stage = "playwright_rendered"
                needs_escalation, explicit_gate = _looks_blocked_or_empty(
                    status_code, pw_html, extracted_md
                )
        except Exception as pw_exc:
            meta["playwright_note"] = str(pw_exc)

    # Stage 3: Optional Pro Extractor (Jina / Firecrawl)
    if needs_escalation or len(extracted_md.strip()) < 200:
        try:
            pro = await _fetch_with_pro_extractor(ctx, safe_url)
            if pro is not None:
                pro_md, pro_stage = pro
                if len(pro_md) > len(extracted_md):
                    extracted_md = pro_md
                    stage = pro_stage
                    needs_escalation = False
                    explicit_gate = False
        except Exception as pro_exc:
            meta["pro_extractor_note"] = str(pro_exc)

    if explicit_gate and len(extracted_md.strip()) < 350:
        return {
            "status": "EXTRACTION_BLOCKED",
            "stage": stage,
            "status_code": status_code,
            "url": safe_url,
            "final_url": final_url,
            "title": meta.get("title", ""),
            "reason": (
                "Target site returned an authentication, anti-bot, or CAPTCHA gate "
                f"(HTTP {status_code}) after multi-stage extraction."
            ),
            "content": extracted_md[:1000],
        }

    result_meta = {
        "status": "ok",
        "stage": stage,
        "status_code": status_code,
        "final_url": final_url,
        **meta,
    }
    _cache_put(ctx.account_id, safe_url, extracted_md, result_meta)
    slice_text = extracted_md[offset : offset + max_chars]
    return {
        **result_meta,
        "url": safe_url,
        "total_chars": len(extracted_md),
        "offset": offset,
        "returned_chars": len(slice_text),
        "has_more": offset + len(slice_text) < len(extracted_md),
        "content": slice_text,
    }


async def read_page_chunk(
    ctx: ToolRuntimeContext, *, url: str, offset: int, max_chars: int = _DEFAULT_SLICE_CHARS
) -> dict[str, Any]:
    """Read a subsequent character slice of an extracted webpage."""
    return await extract_url_content(ctx, url=url, offset=max(0, offset), max_chars=max_chars)


async def find_in_page(
    ctx: ToolRuntimeContext, *, url: str, query: str, max_matches: int = 8
) -> dict[str, Any]:
    """Search within an extracted webpage and return matching excerpts with character offsets."""
    safe_url = await validate_public_url(url)
    cached = _cache_get(ctx.account_id, safe_url)
    if cached is None:
        await extract_url_content(ctx, url=safe_url)
        cached = _cache_get(ctx.account_id, safe_url)
    if cached is None:
        return {"url": safe_url, "query": query, "matches": []}

    full_md, _ = cached
    pattern = re.compile(re.escape(query), re.IGNORECASE)
    matches: list[dict[str, Any]] = []
    for m in pattern.finditer(full_md):
        start = max(0, m.start() - 250)
        end = min(len(full_md), m.end() + 450)
        matches.append({"offset": m.start(), "excerpt": full_md[start:end]})
        if len(matches) >= max_matches:
            break
    return {"url": safe_url, "query": query, "total_chars": len(full_md), "matches": matches}

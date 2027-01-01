import re
from decimal import Decimal

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agents.models import Agent
from app.modules.chats.models import Chat
from app.modules.dashboard.schemas import (
    DashboardAgentItem,
    DashboardConversationsCard,
    DashboardDailyActivityItem,
    DashboardInfrastructureCard,
    DashboardMemoryStats,
    DashboardOverviewResponse,
    DashboardRecentActivityItem,
    DashboardRecentChatItem,
    DashboardSpendCard,
    DashboardTokenCard,
    DashboardTopModelItem,
)
from app.modules.knowledge.models import KnowledgeDocument
from app.modules.mcp.models import McpServerConfig
from app.modules.memory.models import AccountMemory
from app.modules.providers.models import ProviderConfig
from app.modules.providers.schemas import resolve_active_models
from app.modules.usage.models import UsageEvent
from app.modules.usage.service import get_usage_summary

_CHAT_CITATION_RE = re.compile(r"\[chat:[0-9a-fA-F-]{36}[^\]]*\]")
_COLON_PREFIX_RE = re.compile(r"^[A-Za-z0-9 .-]{2,24}:\s+")
_ISO_DATE_SUFFIX_RE = re.compile(r"-\d{4}-\d{2}-\d{2}$")
_COMPACT_DATE_SUFFIX_RE = re.compile(r"-\d{8}$")
_PREVIEW_DATE_SUFFIX_RE = re.compile(r"-(preview|exp)-\d{2}-\d{2}$", re.IGNORECASE)
_SHORT_DATE_SUFFIX_RE = re.compile(r"-(\d{4})$")
_CLAUDE_VER_RE = re.compile(r"\b(claude(?:-[a-z]+)?)-(\d)-(\d)\b", re.IGNORECASE)
_STUCK_VER_RE = re.compile(r"\b([a-z]+)(\d+\.\d+)\b", re.IGNORECASE)
_GPT_VER_RE = re.compile(r"^\d+(?:\.\d+)?[a-z]?$", re.IGNORECASE)
_O_SERIES_RE = re.compile(r"^o\d+[a-z]*$", re.IGNORECASE)
_PARAM_SIZE_RE = re.compile(r"^\d+(?:\.\d+)?b$", re.IGNORECASE)
_R_VER_RE = re.compile(r"^r\d+$", re.IGNORECASE)
_V_VER_RE = re.compile(r"^v\d+(?:\.\d+)?$", re.IGNORECASE)
_NUM_RE = re.compile(r"^\d+(?:\.\d+)?$")
_SPLIT_RE = re.compile(r"[-_\s]+")

_EXACT_TOKEN_CASE: dict[str, str] = {
    "gpt": "GPT",
    "chatgpt": "ChatGPT",
    "claude": "Claude",
    "gemini": "Gemini",
    "gemma": "Gemma",
    "mistral": "Mistral",
    "mixtral": "Mixtral",
    "codestral": "Codestral",
    "pixtral": "Pixtral",
    "ministral": "Ministral",
    "devstral": "Devstral",
    "magistral": "Magistral",
    "deepseek": "DeepSeek",
    "llama": "Llama",
    "qwen": "Qwen",
    "qwq": "QwQ",
    "glm": "GLM",
    "grok": "Grok",
    "sonnet": "Sonnet",
    "opus": "Opus",
    "haiku": "Haiku",
    "flash": "Flash",
    "pro": "Pro",
    "ultra": "Ultra",
    "lite": "Lite",
    "mini": "Mini",
    "nano": "Nano",
    "micro": "Micro",
    "turbo": "Turbo",
    "preview": "Preview",
    "instruct": "Instruct",
    "thinking": "Thinking",
    "reasoning": "Reasoning",
    "coder": "Coder",
    "vision": "Vision",
    "audio": "Audio",
    "omni": "Omni",
    "vl": "VL",
    "ai": "AI",
    "llm": "LLM",
    "api": "API",
    "tts": "TTS",
    "stt": "STT",
    "hd": "HD",
    "xl": "XL",
    "exp": "Experimental",
    "experimental": "Experimental",
    "free": "Free",
}


def _clean_display_name(raw_name: str) -> str:
    trimmed = raw_name.strip()
    return _COLON_PREFIX_RE.sub("", trimmed) or trimmed


def _format_model_display_name(model_id: str, display_names: dict[str, str]) -> str:
    raw = model_id.strip()
    if not raw:
        return ""

    if raw in display_names and display_names[raw].strip():
        return _clean_display_name(display_names[raw])
    low_raw = raw.lower()
    for k, v in display_names.items():
        if k.lower() == low_raw and v.strip():
            return _clean_display_name(v)

    base = raw.split("/")[-1]
    tag_suffix = ""
    if ":" in base:
        left, right = base.split(":", 1)
        if left:
            base = left
            tag = right.strip()
            if tag and not tag[0].isdigit():
                pretty_tag = _EXACT_TOKEN_CASE.get(tag.lower(), tag[0].upper() + tag[1:])
                tag_suffix = f" ({pretty_tag})"

    base = re.sub(r"-latest$", "", base, flags=re.IGNORECASE)
    base = _ISO_DATE_SUFFIX_RE.sub("", base)
    base = _COMPACT_DATE_SUFFIX_RE.sub("", base)
    base = _PREVIEW_DATE_SUFFIX_RE.sub(
        lambda m: "-exp" if "exp" in m.group(1).lower() else "-preview", base
    )

    def _strip_short_date(m: re.Match[str]) -> str:
        digits = m.group(1)
        mm = int(digits[:2])
        dd = int(digits[2:])
        return "" if (1 <= mm <= 12 and 1 <= dd <= 31) else m.group(0)

    base = _SHORT_DATE_SUFFIX_RE.sub(_strip_short_date, base)
    base = _CLAUDE_VER_RE.sub(r"\1-\2.\3", base)
    base = _STUCK_VER_RE.sub(
        lambda m: f"{m.group(1)}-{m.group(2)}"
        if m.group(1).lower() == "gpt"
        else f"{m.group(1)} {m.group(2)}",
        base,
    )

    tokens = [t for t in _SPLIT_RE.split(base) if t]
    formatted: list[str] = []
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        low = tok.lower()
        if low == "gpt" and i + 1 < len(tokens) and _GPT_VER_RE.match(tokens[i + 1]):
            formatted.append(f"GPT {tokens[i + 1].lower()}")
            i += 2
            continue
        if _O_SERIES_RE.match(low):
            formatted.append(low)
        elif _PARAM_SIZE_RE.match(low) or _R_VER_RE.match(low):
            formatted.append(low.upper())
        elif _V_VER_RE.match(low):
            formatted.append(low)
        elif low in _EXACT_TOKEN_CASE:
            formatted.append(_EXACT_TOKEN_CASE[low])
        elif _NUM_RE.match(tok):
            formatted.append(tok)
        else:
            formatted.append(tok[0].upper() + tok[1:])
        i += 1

    return f"{' '.join(formatted)}{tag_suffix}".strip() or raw


def _format_usd(amount: Decimal | float, decimals: int = 4) -> str:
    return f"${Decimal(str(amount)):.{decimals}f}"


async def get_dashboard_overview(
    db: AsyncSession, *, days: int = 30
) -> DashboardOverviewResponse:
    summary = await get_usage_summary(db, days=days)

    total_tokens = summary.total_input_tokens + summary.total_output_tokens
    if total_tokens > 0:
        input_share_pct = round((summary.total_input_tokens / total_tokens) * 100)
        output_share_pct = 100 - input_share_pct
    else:
        input_share_pct = 50
        output_share_pct = 50

    avg_cost = (
        summary.total_cost_usd / summary.total_requests
        if summary.total_requests > 0
        else Decimal("0")
    )

    # Chats counts + top 6 recent (only needed columns)
    chat_counts_row = (
        await db.execute(
            select(
                func.count(Chat.id),
                func.count(case((Chat.is_pinned.is_(True), 1))),
            ).where(Chat.is_archived.is_(False))
        )
    ).one()
    chats_total = int(chat_counts_row[0] or 0)
    chats_pinned = int(chat_counts_row[1] or 0)

    recent_chat_rows = (
        await db.execute(
            select(Chat.id, Chat.title, Chat.is_pinned)
            .where(Chat.is_archived.is_(False))
            .order_by(Chat.is_pinned.desc(), Chat.updated_at.desc())
            .limit(6)
        )
    ).all()

    # Agents count + top 6 (primary first, no system prompt)
    agents_total = int((await db.execute(select(func.count(Agent.id)))).scalar_one() or 0)
    agent_rows = (
        await db.execute(
            select(
                Agent.id,
                Agent.name,
                Agent.avatar_emoji,
                Agent.is_default,
                Agent.enabled_tools_json,
            )
            .order_by(Agent.is_default.desc(), Agent.created_at.desc())
            .limit(6)
        )
    ).all()

    # Providers aggregate + display name map (no keys/secrets loaded)
    provider_rows = (
        await db.execute(
            select(
                ProviderConfig.is_enabled,
                ProviderConfig.models_json,
                ProviderConfig.custom_models_json,
                ProviderConfig.enabled_models_json,
                ProviderConfig.default_model,
                ProviderConfig.model_display_names_json,
            )
        )
    ).all()
    active_providers_count = 0
    enabled_models_count = 0
    display_names: dict[str, str] = {}
    for row in provider_rows:
        if row.is_enabled:
            active_providers_count += 1
        enabled_models_count += len(
            resolve_active_models(
                row.models_json,
                row.custom_models_json,
                row.enabled_models_json,
                row.default_model,
            )
        )
        raw_names = row.model_display_names_json or {}
        if isinstance(raw_names, dict):
            for k, v in raw_names.items():
                if k and v and k not in display_names:
                    display_names[str(k)] = str(v)

    # Knowledge & MCP counts only
    knowledge_docs_count = int(
        (await db.execute(select(func.count(KnowledgeDocument.id)))).scalar_one() or 0
    )
    mcp_servers_count = int(
        (await db.execute(select(func.count(McpServerConfig.id)))).scalar_one() or 0
    )

    # Living memory version + citation count (never send markdown content)
    mem_row = (
        await db.execute(
            select(AccountMemory.version, AccountMemory.content_md)
            .where(AccountMemory.agent_id.is_(None))
            .limit(1)
        )
    ).first()
    if mem_row is not None:
        version_label = f"v{mem_row.version}"
        citation_count = len(_CHAT_CITATION_RE.findall(mem_row.content_md or ""))
    else:
        version_label = "Ready"
        citation_count = 0

    # Daily activity (last 10 days with precomputed percentages)
    max_daily_tokens = max(
        (d.input_tokens + d.output_tokens for d in summary.daily),
        default=1,
    ) or 1
    daily_activity = [
        DashboardDailyActivityItem(
            date=d.date,
            total_tokens=d.input_tokens + d.output_tokens,
            estimated_cost_display=_format_usd(d.estimated_cost_usd, 4),
            bar_pct=max(4, round(((d.input_tokens + d.output_tokens) / max_daily_tokens) * 100)),
        )
        for d in summary.daily[-10:]
    ]

    # Top 6 models with pre-resolved display names and bar percentages
    max_model_tokens = max(
        (m.input_tokens + m.output_tokens for m in summary.by_model),
        default=1,
    ) or 1
    top_models = [
        DashboardTopModelItem(
            model_id=m.key,
            display_name=_format_model_display_name(m.key, display_names),
            requests=m.requests,
            bar_pct=max(6, round(((m.input_tokens + m.output_tokens) / max_model_tokens) * 100)),
        )
        for m in summary.by_model[:6]
    ]

    # Recent 6 usage events (only needed columns)
    event_rows = (
        await db.execute(
            select(
                UsageEvent.id,
                UsageEvent.model_id,
                UsageEvent.call_type,
                UsageEvent.latency_ms,
                UsageEvent.estimated_cost_usd,
            )
            .order_by(UsageEvent.created_at.desc())
            .limit(6)
        )
    ).all()
    recent_activity = [
        DashboardRecentActivityItem(
            id=ev.id,
            model_id=ev.model_id,
            display_name=_format_model_display_name(ev.model_id, display_names),
            call_type=ev.call_type,
            latency_ms=ev.latency_ms,
            estimated_cost_display=_format_usd(ev.estimated_cost_usd, 4),
        )
        for ev in event_rows
    ]

    return DashboardOverviewResponse(
        days=days,
        spend=DashboardSpendCard(
            total_requests=summary.total_requests,
            total_cost_display=_format_usd(summary.total_cost_usd, 4),
            avg_cost_per_request_display=_format_usd(avg_cost, 5),
            models_used_count=len(summary.by_model),
        ),
        tokens=DashboardTokenCard(
            total_tokens=total_tokens,
            input_tokens=summary.total_input_tokens,
            output_tokens=summary.total_output_tokens,
            input_share_pct=input_share_pct,
            output_share_pct=output_share_pct,
        ),
        conversations=DashboardConversationsCard(
            total_count=chats_total,
            pinned_count=chats_pinned,
            agents_count=agents_total,
        ),
        infrastructure=DashboardInfrastructureCard(
            enabled_models_count=enabled_models_count,
            active_providers_count=active_providers_count,
            knowledge_docs_count=knowledge_docs_count,
            mcp_servers_count=mcp_servers_count,
        ),
        memory=DashboardMemoryStats(
            version_label=version_label,
            citation_count=citation_count,
        ),
        daily_activity=daily_activity,
        recent_chats=[
            DashboardRecentChatItem(id=c.id, title=c.title, is_pinned=bool(c.is_pinned))
            for c in recent_chat_rows
        ],
        top_models=top_models,
        agents=[
            DashboardAgentItem(
                id=a.id,
                name=a.name,
                avatar_emoji=a.avatar_emoji,
                is_default=bool(a.is_default),
                tools_label=(
                    "All" if a.enabled_tools_json is None else str(len(a.enabled_tools_json))
                ),
            )
            for a in agent_rows
        ],
        recent_activity=recent_activity,
    )

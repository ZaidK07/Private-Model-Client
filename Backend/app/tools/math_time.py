from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo, available_timezones

import sympy as sp


def evaluate_math(*, expression: str, precision: int = 12) -> dict[str, Any]:
    """Safely evaluate arithmetic, algebraic, or symbolic math using SymPy."""
    cleaned = expression.strip()
    if not cleaned or len(cleaned) > 500:
        return {"status": "error", "detail": "Expression must be between 1 and 500 characters."}
    # Disallow attribute access / dunder tricks
    if "__" in cleaned or "import" in cleaned.lower():
        return {"status": "error", "detail": "Disallowed tokens in expression."}

    try:
        expr = sp.sympify(cleaned, evaluate=True)
        simplified = sp.simplify(expr)
        numeric: str | None = None
        if simplified.is_number:
            numeric = str(simplified.evalf(n=max(2, min(precision, 50))))
        return {
            "status": "ok",
            "expression": cleaned,
            "exact": str(simplified),
            "numeric": numeric,
        }
    except Exception as exc:
        return {"status": "error", "expression": cleaned, "detail": str(exc)}


def convert_datetime_timezone(
    *,
    action: str = "now",
    datetime_iso: str | None = None,
    from_tz: str = "UTC",
    to_tz: str = "UTC",
) -> dict[str, Any]:
    """Get current time or convert an ISO-8601 timestamp between IANA timezones."""
    zones = available_timezones()
    if from_tz not in zones:
        return {"status": "error", "detail": f"Unknown timezone: {from_tz}"}
    if to_tz not in zones:
        return {"status": "error", "detail": f"Unknown timezone: {to_tz}"}

    if action == "now" or not datetime_iso:
        now_utc = datetime.now(UTC)
        target = now_utc.astimezone(ZoneInfo(to_tz))
        return {
            "status": "ok",
            "utc_iso": now_utc.isoformat(),
            "target_tz": to_tz,
            "target_iso": target.isoformat(),
            "formatted": target.strftime("%Y-%m-%d %H:%M:%S %Z"),
        }

    try:
        parsed = datetime.fromisoformat(datetime_iso.strip().replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=ZoneInfo(from_tz))
        converted = parsed.astimezone(ZoneInfo(to_tz))
        return {
            "status": "ok",
            "source_iso": parsed.isoformat(),
            "target_tz": to_tz,
            "target_iso": converted.isoformat(),
            "formatted": converted.strftime("%Y-%m-%d %H:%M:%S %Z"),
        }
    except Exception as exc:
        return {"status": "error", "detail": f"Invalid ISO datetime: {exc}"}

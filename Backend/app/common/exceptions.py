import re

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse


class PMCError(Exception):
    """Base application error mapped to structured JSON responses."""

    status_code: int = status.HTTP_400_BAD_REQUEST
    code: str = "bad_request"

    def __init__(self, message: str, *, code: str | None = None, status_code: int | None = None):
        super().__init__(message)
        self.message = message
        if code is not None:
            self.code = code
        if status_code is not None:
            self.status_code = status_code


class UnauthorizedError(PMCError):
    status_code = status.HTTP_401_UNAUTHORIZED
    code = "unauthorized"


class ForbiddenError(PMCError):
    status_code = status.HTTP_403_FORBIDDEN
    code = "forbidden"


class NotFoundError(PMCError):
    status_code = status.HTTP_404_NOT_FOUND
    code = "not_found"


class ConflictError(PMCError):
    status_code = status.HTTP_409_CONFLICT
    code = "conflict"


class ValidationError(PMCError):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "validation_error"


class TenantContextMissingError(PMCError):
    status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
    code = "tenant_context_missing"


class TenantViolationError(PMCError):
    status_code = status.HTTP_403_FORBIDDEN
    code = "tenant_violation"


class ExternalBlockedError(PMCError):
    status_code = status.HTTP_502_BAD_GATEWAY
    code = "external_blocked"


_STATUS_CODE_RE = re.compile(r"\b(?:status(?:_code)?|code|http)\s*[:=]?\s*(4\d{2}|5\d{2})\b", re.I)


def _extract_status_code(exc: BaseException) -> int | None:
    """Extract an HTTP status code from common LLM SDK exceptions."""
    for attr in ("status_code", "code"):
        val = getattr(exc, attr, None)
        if isinstance(val, int) and 400 <= val < 600:
            return val
    resp = getattr(exc, "response", None)
    if resp is not None:
        resp_code = getattr(resp, "status_code", None)
        if isinstance(resp_code, int) and 400 <= resp_code < 600:
            return resp_code
    match = _STATUS_CODE_RE.search(str(exc or ""))
    if match:
        return int(match.group(1))
    return None


def is_high_demand_error(exc: BaseException) -> bool:
    """Return True for transient 503/529 high-demand or overloaded provider errors."""
    if isinstance(exc, PMCError):
        return False

    status_code = _extract_status_code(exc)
    if status_code in {400, 401, 402, 403, 404, 413, 422}:
        return False
    if status_code in {503, 529}:
        return True

    lowered = " ".join(str(exc or "").split()).lower()
    if any(
        hard in lowered
        for hard in (
            "invalid api key",
            "api_key_invalid",
            "insufficient_quota",
            "exceeded your current quota",
            "credit balance",
            "billing",
            "context_length_exceeded",
        )
    ):
        return False

    return any(
        marker in lowered
        for marker in (
            "experiencing high demand",
            "high demand",
            "overloaded_error",
            "model is overloaded",
            "overloaded",
            "service unavailable",
            "temporarily unavailable",
            "statuscode.unavailable",
            "'status': 'unavailable'",
            '"status": "unavailable"',
            "at capacity",
            "server is busy",
            "too busy",
            "try again later",
            "503 unavailable",
            "529 ",
        )
    )


def format_provider_error_info(exc: BaseException) -> tuple[str, str]:
    """Map provider SDK errors to stable custom codes and concise user-facing messages."""
    if isinstance(exc, PMCError):
        return exc.code, exc.message

    raw = " ".join(str(exc or "").split()).strip()
    lowered = raw.lower()
    status_code = _extract_status_code(exc)

    if not raw:
        return (
            "provider_error",
            "The model couldn't complete this request. Please try again.",
        )

    if (
        status_code == 401
        or "incorrect api key" in lowered
        or "invalid api key" in lowered
        or "api_key_invalid" in lowered
        or "api key not valid" in lowered
        or "authentication" in lowered
        or "unauthorized" in lowered
    ):
        return (
            "invalid_api_key",
            "Invalid API key. Check your provider credentials in Settings.",
        )

    if (
        status_code == 402
        or "insufficient_quota" in lowered
        or "exceeded your current quota" in lowered
        or "quota exceeded" in lowered
        or "quota_limit" in lowered
        or "billing" in lowered
        or "credit balance" in lowered
        or "spending limit" in lowered
        or "hard limit" in lowered
        or "out of credits" in lowered
    ):
        return (
            "quota_exceeded",
            "Usage quota exhausted. Check your provider plan or billing limit.",
        )

    if (
        status_code == 429
        or "resourceexhausted" in lowered
        or "resource exhausted" in lowered
        or "rate limit" in lowered
        or "rate_limit" in lowered
        or "ratelimiterror" in lowered
        or "too many requests" in lowered
        or "requests per minute" in lowered
        or "tokens per minute" in lowered
        or "usage limit" in lowered
        or "daily limit" in lowered
    ):
        return (
            "rate_limit",
            "Rate limit reached. Wait a few seconds and try again.",
        )

    if is_high_demand_error(exc):
        return (
            "high_demand",
            "This model is experiencing high demand right now. Please try again shortly.",
        )

    if (
        status_code == 403
        or "permission_denied" in lowered
        or "permission denied" in lowered
    ):
        return (
            "permission_denied",
            "Access denied. Check your API key permissions for this model.",
        )

    if (
        status_code == 404
        or "not found" in lowered
        or "does not exist" in lowered
        or "not supported for generatecontent" in lowered
    ):
        return (
            "model_not_found",
            "This model is unavailable or unsupported by the selected provider.",
        )

    if (
        "context_length_exceeded" in lowered
        or "maximum context length" in lowered
        or "exceeds the maximum number of tokens" in lowered
        or "token limit" in lowered
        or "prompt is too long" in lowered
    ):
        return (
            "context_limit",
            "This chat exceeded the model's context limit. Start a new chat or trim files.",
        )

    if status_code == 413 or "payload too large" in lowered or "request too large" in lowered:
        return (
            "payload_too_large",
            "Request is too large for this model. Shorten your message or trim attachments.",
        )

    if "thought_signature" in lowered:
        return (
            "tool_state_error",
            "This model couldn't continue the tool call state. Please retry your message.",
        )

    if "safety" in lowered or "content_filter" in lowered or "blocked" in lowered:
        return (
            "safety_blocked",
            "The response was blocked by the provider's safety filter.",
        )

    if (
        status_code in {500, 502, 504}
        or "internal server error" in lowered
        or "bad gateway" in lowered
    ):
        return (
            "provider_unavailable",
            "The provider is temporarily unavailable. Please try again in a moment.",
        )

    if "timed out" in lowered or "timeout" in lowered:
        return (
            "timeout",
            "The request timed out. Please try again.",
        )

    if (
        "connecterror" in lowered
        or "connection refused" in lowered
        or "failed to connect" in lowered
        or "name resolution" in lowered
    ):
        return (
            "connection_error",
            "Couldn't reach the provider. Check your network connection or Base URL.",
        )

    return (
        "provider_error",
        "The model couldn't complete this request. Please try again or switch models.",
    )


def format_provider_error(exc: BaseException) -> str:
    """Convert provider SDK exceptions into our concise custom messages."""
    return format_provider_error_info(exc)[1]


def register_exception_handlers(app: FastAPI) -> None:
    """Register global FastAPI exception handlers for PMC domain errors."""

    @app.exception_handler(PMCError)
    async def handle_pmc_error(_request: Request, exc: PMCError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.message, "code": exc.code},
        )

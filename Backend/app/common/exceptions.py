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


_URL_NOISE_RE = re.compile(
    r"\b(?:Please refer to|See|For more (?:details|info|information))\b.*$",
    re.I,
)
_HTTP_URL_RE = re.compile(r"https?://\S+")


def format_provider_error(exc: BaseException) -> str:
    """Convert verbose model-provider SDK exceptions into concise, actionable messages."""
    if isinstance(exc, PMCError):
        return exc.message

    raw = " ".join(str(exc or "").split()).strip()
    lowered = raw.lower()
    if not raw:
        return "Model request failed due to an unexpected provider error."

    if (
        "incorrect api key" in lowered
        or "invalid api key" in lowered
        or "api_key_invalid" in lowered
        or "api key not valid" in lowered
        or "authentication" in lowered
        or "401" in lowered
    ):
        return "Invalid API key — check your provider credentials in Settings."

    if (
        "insufficient_quota" in lowered
        or "exceeded your current quota" in lowered
        or "billing" in lowered
        or "credit balance" in lowered
        or "402" in lowered
    ):
        return "Provider quota or billing limit exceeded — check your API plan."

    if (
        "resourceexhausted" in lowered
        or "resource exhausted" in lowered
        or "rate limit" in lowered
        or "too many requests" in lowered
        or "429" in lowered
    ):
        return "Rate limit reached — please wait a moment and try again."

    if "permission_denied" in lowered or "permission denied" in lowered or " 403" in lowered:
        return "Access denied by provider — check API key permissions for this model."

    if (
        "not found" in lowered
        or "does not exist" in lowered
        or "not supported for generatecontent" in lowered
        or "404" in lowered
    ):
        return "Selected model is unavailable or unsupported by this provider."

    if (
        "context_length_exceeded" in lowered
        or "maximum context length" in lowered
        or "exceeds the maximum number of tokens" in lowered
        or "token limit" in lowered
    ):
        return "Conversation exceeds this model's context limit — start a new chat or trim files."

    if "thought_signature" in lowered:
        return "Gemini rejected tool-call state (missing thought signature)."

    if "safety" in lowered or "content_filter" in lowered or "blocked" in lowered:
        return "Response was blocked by the provider's safety filter."

    if "timed out" in lowered or "timeout" in lowered:
        return "Provider request timed out — please try again."

    if (
        "connecterror" in lowered
        or "connection refused" in lowered
        or "failed to connect" in lowered
        or "name resolution" in lowered
    ):
        return "Unable to reach the provider endpoint — check network or Base URL."

    cleaned = re.sub(
        r"^(?:Invalid argument provided to [^:]+:\s*|Error code:\s*\d+\s*-\s*)",
        "",
        raw,
    )
    cleaned = _URL_NOISE_RE.sub("", cleaned)
    cleaned = _HTTP_URL_RE.sub("", cleaned)
    cleaned = re.sub(r"\s*Additional data,.*$", "", cleaned, flags=re.I).strip(" .:-")
    first_sentence = cleaned.split(". ")[0].strip()
    concise = first_sentence or cleaned or "Provider returned an error."
    if len(concise) > 150:
        concise = concise[:147].rstrip() + "..."
    return concise


def register_exception_handlers(app: FastAPI) -> None:
    """Register global FastAPI exception handlers for PMC domain errors."""

    @app.exception_handler(PMCError)
    async def handle_pmc_error(_request: Request, exc: PMCError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.message, "code": exc.code},
        )

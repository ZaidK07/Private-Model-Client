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


def register_exception_handlers(app: FastAPI) -> None:
    """Register global FastAPI exception handlers for PMC domain errors."""

    @app.exception_handler(PMCError)
    async def handle_pmc_error(_request: Request, exc: PMCError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.message, "code": exc.code},
        )

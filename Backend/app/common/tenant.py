from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar, Token
from uuid import UUID

from sqlalchemy import ForeignKey, Uuid, event, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import (
    Mapped,
    ORMExecuteState,
    Session,
    mapped_column,
    with_loader_criteria,
)

from app.common.exceptions import TenantContextMissingError, TenantViolationError

# Request/task-scoped active tenant account ID.
current_account_id: ContextVar[UUID | None] = ContextVar("current_account_id", default=None)


class TenantMixin:
    """Mixin adding strict multi-tenant account_id ownership to an ORM model."""

    account_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )


@contextmanager
def bind_tenant_context(account_id: UUID | None) -> Iterator[None]:
    """Bind the active tenant account_id for the current async/sync execution scope."""
    token: Token[UUID | None] = current_account_id.set(account_id)
    try:
        yield
    finally:
        current_account_id.reset(token)


async def set_postgres_rls_context(session: AsyncSession, account_id: UUID | None) -> None:
    """Set PostgreSQL transaction-local RLS GUC when connected to PostgreSQL."""
    bind = session.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        val = str(account_id) if account_id is not None else ""
        await session.execute(
            text("SELECT set_config('app.current_account_id', :aid, true)"),
            {"aid": val},
        )


def _statement_touches_tenant_model(execute_state: ORMExecuteState) -> bool:
    """Determine if an ORM statement targets or loads any TenantMixin subclass."""
    if execute_state.bind_mapper is not None and issubclass(
        execute_state.bind_mapper.class_, TenantMixin
    ):
        return True
    for mapper in execute_state.all_mappers:
        if issubclass(mapper.class_, TenantMixin):
            return True
    return False


def _install_tenant_hooks() -> None:
    """Install global SQLAlchemy ORM hooks for automatic multi-tenant isolation."""

    @event.listens_for(Session, "do_orm_execute")
    def _enforce_tenant_on_execute(execute_state: ORMExecuteState) -> None:
        if execute_state.execution_options.get("include_all_tenants", False):
            return

        if not (execute_state.is_select or execute_state.is_update or execute_state.is_delete):
            return

        account_id = current_account_id.get()
        if account_id is None:
            # Fail closed on any tenant-aware ORM operation missing tenant context.
            if _statement_touches_tenant_model(execute_state):
                raise TenantContextMissingError(
                    "Tenant account context is required for this database operation."
                )
            return

        if execute_state.is_select:
            execute_state.statement = execute_state.statement.options(
                with_loader_criteria(
                    TenantMixin,
                    lambda cls: cls.account_id == account_id,
                    include_aliases=True,
                )
            )
        elif execute_state.is_update or execute_state.is_delete:
            mapper = execute_state.bind_mapper
            if mapper is not None and issubclass(mapper.class_, TenantMixin):
                execute_state.statement = execute_state.statement.where(
                    mapper.class_.account_id == account_id
                )
            execute_state.statement = execute_state.statement.options(
                with_loader_criteria(
                    TenantMixin,
                    lambda cls: cls.account_id == account_id,
                    include_aliases=True,
                )
            )

    @event.listens_for(Session, "before_flush")
    def _enforce_tenant_on_flush(
        session: Session, _flush_context: object, _instances: object
    ) -> None:
        if session.info.get("include_all_tenants", False):
            return

        account_id = current_account_id.get()

        for obj in session.new:
            if isinstance(obj, TenantMixin):
                if account_id is None:
                    raise TenantContextMissingError(
                        "Cannot persist tenant-scoped entity without active account context."
                    )
                if obj.account_id is None:
                    obj.account_id = account_id
                elif obj.account_id != account_id:
                    raise TenantViolationError(
                        "Cross-tenant insert blocked: account_id does not match active session."
                    )

        for obj in (*session.dirty, *session.deleted):
            if isinstance(obj, TenantMixin):
                if account_id is None:
                    raise TenantContextMissingError(
                        "Cannot modify or delete tenant entity without active account context."
                    )
                if obj.account_id != account_id:
                    raise TenantViolationError(
                        "Cross-tenant mutation blocked: account_id does not match active session."
                    )


_install_tenant_hooks()

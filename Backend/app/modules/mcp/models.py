from sqlalchemy import JSON, Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.common.db import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.common.tenant import TenantMixin


class McpServerConfig(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Per-account Model Context Protocol (MCP) server configuration."""

    __tablename__ = "mcp_server_configs"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    transport: Mapped[str] = mapped_column(String(32), default="streamable_http", nullable=False)
    url: Mapped[str] = mapped_column(String(512), nullable=False)
    encrypted_headers_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    has_headers: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    require_approval: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    cached_tools_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)

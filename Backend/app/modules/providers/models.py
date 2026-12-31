from uuid import UUID

from sqlalchemy import JSON, Boolean, ForeignKey, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.common.db import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.common.tenant import TenantMixin


class ProviderConfig(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Encrypted BYOK model provider configuration per account."""

    __tablename__ = "provider_configs"

    provider_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    encrypted_api_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    key_preview: Mapped[str | None] = mapped_column(String(32), nullable=True)
    base_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    models_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    custom_models_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    enabled_models_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    model_display_names_json: Mapped[dict[str, str]] = mapped_column(
        JSON, default=dict, nullable=False
    )
    default_model: Mapped[str | None] = mapped_column(String(160), nullable=True)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class AccountToolSettings(Base, UUIDPrimaryKeyMixin, TenantMixin, TimestampMixin):
    """Per-account search, extractor, embedding, and utility model settings."""

    __tablename__ = "account_tool_settings"

    search_provider: Mapped[str] = mapped_column(String(40), default="duckduckgo", nullable=False)
    encrypted_search_api_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    search_key_preview: Mapped[str | None] = mapped_column(String(32), nullable=True)
    searxng_url: Mapped[str | None] = mapped_column(String(512), nullable=True)

    pro_extractor_provider: Mapped[str | None] = mapped_column(String(40), nullable=True)
    encrypted_extractor_api_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    extractor_key_preview: Mapped[str | None] = mapped_column(String(32), nullable=True)

    embedding_provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    embedding_model: Mapped[str | None] = mapped_column(String(160), nullable=True)

    image_provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    image_model: Mapped[str | None] = mapped_column(String(160), nullable=True)

    title_provider_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("provider_configs.id", ondelete="SET NULL"),
        nullable=True,
    )
    title_model: Mapped[str | None] = mapped_column(String(160), nullable=True)

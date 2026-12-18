from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    app_name: str = "PMC (Private Model Client)"
    app_env: Literal["development", "staging", "production", "test"] = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"
    cors_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:4905", "http://127.0.0.1:4905"]
    )
    allow_self_registration: bool = True

    # Database
    database_url: str = "postgresql+asyncpg://pmc:pmc_dev_password@localhost:5432/pmc"

    # Security & Encryption
    jwt_secret_key: str = "dev-only-insecure-jwt-secret-change-in-production-32chars"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 30
    master_encryption_key: str = "dev-only-insecure-master-key-change-in-production"

    # S3-compatible private object storage
    s3_endpoint_url: str | None = "http://localhost:9000"
    s3_access_key: str = "pmc_minio_admin"
    s3_secret_key: str = "pmc_minio_secret_change_me"
    s3_bucket: str = "pmc-storage"
    s3_region: str = "us-east-1"
    s3_use_ssl: bool = False
    s3_presign_expiry_seconds: int = 900

    # Web extraction & uploads
    playwright_enabled: bool = True
    web_fetch_timeout_seconds: int = 25
    max_upload_mb: int = 50

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, v: object) -> list[str]:
        if isinstance(v, str):
            v = v.strip()
            if v.startswith("["):
                import json

                return json.loads(v)
            return [item.strip() for item in v.split(",") if item.strip()]
        return list(v) if isinstance(v, (list, tuple)) else ["http://localhost:4905"]

    def validate_production_secrets(self) -> None:
        """Fail fast in production if insecure default keys are still set."""
        if self.app_env == "production":
            if "dev-only-insecure" in self.jwt_secret_key or len(self.jwt_secret_key) < 32:
                raise RuntimeError("JWT_SECRET_KEY must be set to a strong secret in production.")
            if (
                "dev-only-insecure" in self.master_encryption_key
                or len(self.master_encryption_key) < 32
            ):
                raise RuntimeError(
                    "MASTER_ENCRYPTION_KEY must be set to a strong secret in production."
                )


@lru_cache
def get_settings() -> Settings:
    return Settings()

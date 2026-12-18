import re
from collections.abc import AsyncIterator
from pathlib import Path
from uuid import UUID, uuid4

import aioboto3
from botocore.exceptions import ClientError

from app.config import get_settings

_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_filename(filename: str) -> str:
    base = Path(filename).name.strip() or "file"
    cleaned = _SAFE_FILENAME_RE.sub("_", base)
    return cleaned[:120]


def build_tenant_s3_key(account_id: UUID, category: str, filename: str) -> str:
    """Build a strictly tenant-prefixed S3 object key."""
    safe_cat = _SAFE_FILENAME_RE.sub("", category.strip().lower()) or "files"
    safe_name = sanitize_filename(filename)
    return f"accounts/{account_id}/{safe_cat}/{uuid4().hex}_{safe_name}"


class S3Storage:
    """Reusable async private S3-compatible object storage client."""

    def __init__(self) -> None:
        self._session = aioboto3.Session()

    def _client_kwargs(self) -> dict[str, object]:
        settings = get_settings()
        kwargs: dict[str, object] = {
            "service_name": "s3",
            "region_name": settings.s3_region,
            "aws_access_key_id": settings.s3_access_key,
            "aws_secret_access_key": settings.s3_secret_key,
            "use_ssl": settings.s3_use_ssl,
        }
        if settings.s3_endpoint_url:
            kwargs["endpoint_url"] = settings.s3_endpoint_url
        return kwargs

    async def ensure_bucket_exists(self) -> None:
        settings = get_settings()
        async with self._session.client(**self._client_kwargs()) as client:
            try:
                await client.head_bucket(Bucket=settings.s3_bucket)
            except ClientError:
                await client.create_bucket(Bucket=settings.s3_bucket)

    async def upload_bytes(
        self,
        *,
        account_id: UUID,
        category: str,
        filename: str,
        data: bytes,
        content_type: str = "application/octet-stream",
    ) -> str:
        settings = get_settings()
        key = build_tenant_s3_key(account_id, category, filename)
        async with self._session.client(**self._client_kwargs()) as client:
            try:
                await client.put_object(
                    Bucket=settings.s3_bucket,
                    Key=key,
                    Body=data,
                    ContentType=content_type,
                )
            except ClientError as exc:
                err_code = str(exc.response.get("Error", {}).get("Code", ""))
                if err_code in {"NoSuchBucket", "404"}:
                    await client.create_bucket(Bucket=settings.s3_bucket)
                    await client.put_object(
                        Bucket=settings.s3_bucket,
                        Key=key,
                        Body=data,
                        ContentType=content_type,
                    )
                else:
                    raise
        return key

    async def download_bytes(self, key: str) -> bytes:
        settings = get_settings()
        async with self._session.client(**self._client_kwargs()) as client:
            resp = await client.get_object(Bucket=settings.s3_bucket, Key=key)
            async with resp["Body"] as stream:
                return await stream.read()

    async def stream_object(self, key: str, chunk_size: int = 65536) -> AsyncIterator[bytes]:
        settings = get_settings()
        async with self._session.client(**self._client_kwargs()) as client:
            resp = await client.get_object(Bucket=settings.s3_bucket, Key=key)
            async with resp["Body"] as stream:
                while chunk := await stream.read(chunk_size):
                    yield chunk

    async def delete_object(self, key: str) -> None:
        settings = get_settings()
        async with self._session.client(**self._client_kwargs()) as client:
            await client.delete_object(Bucket=settings.s3_bucket, Key=key)

    async def create_presigned_download_url(
        self, key: str, *, filename: str | None = None, expires_in: int | None = None
    ) -> str:
        settings = get_settings()
        params: dict[str, str] = {"Bucket": settings.s3_bucket, "Key": key}
        if filename:
            safe_name = sanitize_filename(filename)
            params["ResponseContentDisposition"] = f'attachment; filename="{safe_name}"'
        async with self._session.client(**self._client_kwargs()) as client:
            return await client.generate_presigned_url(
                "get_object",
                Params=params,
                ExpiresIn=expires_in or settings.s3_presign_expiry_seconds,
            )


s3_storage = S3Storage()

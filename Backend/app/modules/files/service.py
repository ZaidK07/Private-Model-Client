import hashlib
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.exceptions import NotFoundError, ValidationError
from app.common.parsing import extract_text_from_bytes
from app.common.s3 import s3_storage, sanitize_filename
from app.common.tenant import current_account_id
from app.config import get_settings
from app.modules.files.models import StoredFile


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    return aid


async def save_uploaded_file(
    db: AsyncSession,
    *,
    filename: str,
    content_type: str,
    data: bytes,
    category: str = "upload",
    extracted_text: str | None = None,
) -> StoredFile:
    settings = get_settings()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise ValidationError(f"File exceeds maximum allowed size of {settings.max_upload_mb} MB.")

    aid = _require_account_id()
    safe_name = sanitize_filename(filename)
    checksum = hashlib.sha256(data).hexdigest()

    if extracted_text is None:
        try:
            extracted_text = extract_text_from_bytes(
                data, filename=safe_name, content_type=content_type or ""
            )
        except Exception:
            extracted_text = None

    s3_key = await s3_storage.upload_bytes(
        account_id=aid,
        category=category,
        filename=safe_name,
        data=data,
        content_type=content_type or "application/octet-stream",
    )

    row = StoredFile(
        account_id=aid,
        filename=safe_name,
        content_type=content_type or "application/octet-stream",
        size_bytes=len(data),
        s3_key=s3_key,
        category=category,
        checksum_sha256=checksum,
        extracted_text=extracted_text,
    )
    db.add(row)
    await db.flush()
    await db.refresh(row)
    return row


async def list_files(db: AsyncSession, *, category: str | None = None) -> list[StoredFile]:
    stmt = select(StoredFile).order_by(StoredFile.created_at.desc())
    if category:
        stmt = stmt.where(StoredFile.category == category)
    res = await db.execute(stmt)
    return list(res.scalars().all())


async def get_file_record(db: AsyncSession, file_id: UUID) -> StoredFile:
    res = await db.execute(select(StoredFile).where(StoredFile.id == file_id))
    row = res.scalar_one_or_none()
    if row is None:
        raise NotFoundError("File not found.")
    return row


async def delete_file_record(db: AsyncSession, file_id: UUID) -> None:
    row = await get_file_record(db, file_id)
    try:
        await s3_storage.delete_object(row.s3_key)
    except Exception:
        # Proceed with metadata removal even if backing object was already purged.
        pass
    await db.delete(row)
    await db.flush()

from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.db import get_db
from app.common.s3 import s3_storage
from app.config import get_settings
from app.modules.accounts.models import Account
from app.modules.auth.dependencies import get_current_account
from app.modules.files import service
from app.modules.files.schemas import PresignedUrlResponse, StoredFileRead

router = APIRouter(prefix="/files", tags=["files"])


@router.get("", response_model=list[StoredFileRead])
async def list_account_files(
    category: str | None = Query(default=None),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> list[StoredFileRead]:
    rows = await service.list_files(db, category=category)
    return [StoredFileRead.from_orm_row(r) for r in rows]


@router.post("/upload", response_model=StoredFileRead, status_code=status.HTTP_201_CREATED)
async def upload_file(
    file: UploadFile = File(...),
    category: str = Query(default="upload"),
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> StoredFileRead:
    data = await file.read()
    row = await service.save_uploaded_file(
        db,
        filename=file.filename or "upload.bin",
        content_type=file.content_type or "application/octet-stream",
        data=data,
        category=category,
    )
    return StoredFileRead.from_orm_row(row)


@router.get("/{file_id}", response_model=StoredFileRead)
async def get_file_metadata(
    file_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> StoredFileRead:
    row = await service.get_file_record(db, file_id)
    return StoredFileRead.from_orm_row(row)


@router.get("/{file_id}/download")
async def download_file(
    file_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    row = await service.get_file_record(db, file_id)
    return StreamingResponse(
        s3_storage.stream_object(row.s3_key),
        media_type=row.content_type,
        headers={"Content-Disposition": f'attachment; filename="{row.filename}"'},
    )


@router.get("/{file_id}/presign", response_model=PresignedUrlResponse)
async def presign_file_download(
    file_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> PresignedUrlResponse:
    settings = get_settings()
    row = await service.get_file_record(db, file_id)
    url = await s3_storage.create_presigned_download_url(row.s3_key, filename=row.filename)
    return PresignedUrlResponse(url=url, expires_in=settings.s3_presign_expiry_seconds)


@router.delete("/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_file(
    file_id: UUID,
    _current_account: Account = Depends(get_current_account),
    db: AsyncSession = Depends(get_db),
) -> None:
    await service.delete_file_record(db, file_id)

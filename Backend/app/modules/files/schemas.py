from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class StoredFileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    filename: str
    content_type: str
    size_bytes: int
    category: str
    checksum_sha256: str
    has_extracted_text: bool
    created_at: datetime

    @classmethod
    def from_orm_row(cls, row: object) -> "StoredFileRead":
        return cls(
            id=row.id,  # type: ignore[attr-defined]
            filename=row.filename,  # type: ignore[attr-defined]
            content_type=row.content_type,  # type: ignore[attr-defined]
            size_bytes=row.size_bytes,  # type: ignore[attr-defined]
            category=row.category,  # type: ignore[attr-defined]
            checksum_sha256=row.checksum_sha256,  # type: ignore[attr-defined]
            has_extracted_text=bool(row.extracted_text),  # type: ignore[attr-defined]
            created_at=row.created_at,  # type: ignore[attr-defined]
        )


class PresignedUrlResponse(BaseModel):
    url: str
    expires_in: int

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class MemoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    agent_id: UUID | None
    content_md: str
    version: int
    last_distilled_chat_id: UUID | None
    updated_at: datetime


class MemoryUpdate(BaseModel):
    content_md: str = Field(max_length=150000)
    agent_id: UUID | None = None

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ChatCreate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    agent_id: UUID | None = None
    provider_id: UUID | None = None
    model_id: str | None = Field(default=None, max_length=160)
    system_prompt_override: str | None = Field(default=None, max_length=12000)


class ChatUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    agent_id: UUID | None = None
    provider_id: UUID | None = None
    model_id: str | None = Field(default=None, max_length=160)
    system_prompt_override: str | None = Field(default=None, max_length=12000)
    is_pinned: bool | None = None
    is_archived: bool | None = None


class ChatRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    agent_id: UUID | None
    provider_id: UUID | None
    model_id: str | None
    system_prompt_override: str | None
    active_leaf_id: UUID | None
    is_pinned: bool
    is_archived: bool
    created_at: datetime
    updated_at: datetime


class MessageRead(BaseModel):
    id: UUID
    chat_id: UUID
    parent_id: UUID | None
    role: str
    content: str
    reasoning_content: str | None
    attachments: list[dict[str, Any]]
    tool_calls: list[dict[str, Any]]
    artifacts: list[dict[str, Any]]
    provider_type: str | None
    model_id: str | None
    input_tokens: int
    output_tokens: int
    latency_ms: int
    sibling_ids: list[UUID] = Field(default_factory=list)
    created_at: datetime


class ChatDetailRead(BaseModel):
    chat: ChatRead
    messages: list[MessageRead]


class ChatStreamRequest(BaseModel):
    content: str = Field(default="", max_length=100000)
    parent_id: UUID | None = None
    regenerate_from_message_id: UUID | None = None
    attachment_file_ids: list[UUID] = Field(default_factory=list)
    provider_id: UUID | None = None
    model_id: str | None = Field(default=None, max_length=160)
    agent_id: UUID | None = None


class BranchSwitchRequest(BaseModel):
    message_id: UUID


class ToolApprovalDecisionRequest(BaseModel):
    approved: bool


class ToolInfoRead(BaseModel):
    name: str
    category: str
    description: str
    requires_approval: bool

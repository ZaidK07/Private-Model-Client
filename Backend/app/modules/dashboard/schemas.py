from uuid import UUID

from pydantic import BaseModel


class DashboardSpendCard(BaseModel):
    total_requests: int
    total_cost_display: str
    avg_cost_per_request_display: str
    models_used_count: int


class DashboardTokenCard(BaseModel):
    total_tokens: int
    input_tokens: int
    output_tokens: int
    input_share_pct: int
    output_share_pct: int


class DashboardConversationsCard(BaseModel):
    total_count: int
    pinned_count: int
    agents_count: int


class DashboardInfrastructureCard(BaseModel):
    enabled_models_count: int
    active_providers_count: int
    knowledge_docs_count: int
    mcp_servers_count: int


class DashboardMemoryStats(BaseModel):
    version_label: str
    citation_count: int


class DashboardDailyActivityItem(BaseModel):
    date: str
    total_tokens: int
    estimated_cost_display: str
    bar_pct: int


class DashboardRecentChatItem(BaseModel):
    id: UUID
    title: str
    is_pinned: bool


class DashboardTopModelItem(BaseModel):
    model_id: str
    display_name: str
    requests: int
    bar_pct: int


class DashboardAgentItem(BaseModel):
    id: UUID
    name: str
    avatar_emoji: str
    is_default: bool
    tools_label: str


class DashboardRecentActivityItem(BaseModel):
    id: UUID
    model_id: str
    display_name: str
    call_type: str
    latency_ms: int
    estimated_cost_display: str


class DashboardOverviewResponse(BaseModel):
    days: int
    spend: DashboardSpendCard
    tokens: DashboardTokenCard
    conversations: DashboardConversationsCard
    infrastructure: DashboardInfrastructureCard
    memory: DashboardMemoryStats
    daily_activity: list[DashboardDailyActivityItem]
    recent_chats: list[DashboardRecentChatItem]
    top_models: list[DashboardTopModelItem]
    agents: list[DashboardAgentItem]
    recent_activity: list[DashboardRecentActivityItem]

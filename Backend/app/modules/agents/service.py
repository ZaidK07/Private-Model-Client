from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.exceptions import NotFoundError
from app.common.tenant import current_account_id
from app.modules.agents.models import Agent
from app.modules.agents.schemas import AgentCreate, AgentUpdate


def _require_account_id() -> UUID:
    aid = current_account_id.get()
    if aid is None:
        raise RuntimeError("Active tenant account context is missing.")
    return aid


async def list_agents(db: AsyncSession) -> list[Agent]:
    res = await db.execute(select(Agent).order_by(Agent.is_default.desc(), Agent.created_at.desc()))
    return list(res.scalars().all())


async def get_default_agent(db: AsyncSession) -> Agent | None:
    res = await db.execute(
        select(Agent)
        .where(Agent.is_default.is_(True))
        .order_by(Agent.updated_at.desc())
        .limit(1)
    )
    return res.scalars().first()


async def get_agent(db: AsyncSession, agent_id: UUID) -> Agent:
    res = await db.execute(select(Agent).where(Agent.id == agent_id))
    row = res.scalar_one_or_none()
    if row is None:
        raise NotFoundError("Agent not found.")
    return row


async def create_agent(db: AsyncSession, payload: AgentCreate) -> Agent:
    aid = _require_account_id()
    if payload.is_default:
        await db.execute(update(Agent).values(is_default=False))
    row = Agent(
        account_id=aid,
        name=payload.name.strip(),
        description=payload.description,
        avatar_emoji=payload.avatar_emoji,
        system_prompt=payload.system_prompt,
        default_provider_id=payload.default_provider_id,
        default_model_id=payload.default_model_id,
        temperature=payload.temperature,
        max_tokens=payload.max_tokens,
        enabled_tools_json=payload.enabled_tools,
        enabled_mcp_ids_json=[str(x) for x in payload.enabled_mcp_ids],
        memory_enabled=payload.memory_enabled,
        is_default=payload.is_default,
    )
    db.add(row)
    await db.flush()
    await db.refresh(row)
    return row


async def update_agent(db: AsyncSession, agent_id: UUID, payload: AgentUpdate) -> Agent:
    row = await get_agent(db, agent_id)
    updates = payload.model_dump(exclude_unset=True)
    if updates.get("is_default"):
        await db.execute(update(Agent).where(Agent.id != agent_id).values(is_default=False))
    if "enabled_tools" in updates:
        row.enabled_tools_json = updates.pop("enabled_tools")
    if "enabled_mcp_ids" in updates:
        mcp_ids = updates.pop("enabled_mcp_ids") or []
        row.enabled_mcp_ids_json = [str(x) for x in mcp_ids]
    for k, v in updates.items():
        setattr(row, k, v)
    await db.flush()
    await db.refresh(row)
    return row


async def delete_agent(db: AsyncSession, agent_id: UUID) -> None:
    row = await get_agent(db, agent_id)
    await db.delete(row)
    await db.flush()

from typing import Any, Literal
from uuid import uuid4

from app.tools import ToolRuntimeContext

ArtifactType = Literal["mermaid", "html", "svg", "markdown", "code"]


def create_visual_artifact(
    ctx: ToolRuntimeContext,
    *,
    artifact_type: ArtifactType,
    title: str,
    content: str,
    language: str | None = None,
) -> dict[str, Any]:
    """Create a structured visual artifact (Mermaid diagram, HTML, SVG, report, or code)."""
    artifact = {
        "id": str(uuid4()),
        "type": artifact_type,
        "title": title.strip()[:120] or "Artifact",
        "content": content,
        "language": language or artifact_type,
    }
    ctx.emitted_artifacts.append(artifact)
    return {
        "status": "ok",
        "artifact_id": artifact["id"],
        "type": artifact_type,
        "title": artifact["title"],
        "note": "Artifact rendered in the user's Artifact Drawer.",
    }

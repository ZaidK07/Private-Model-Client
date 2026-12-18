import base64
from typing import Any
from uuid import uuid4

import httpx
from sqlalchemy import select

from app.common.crypto import decrypt_secret
from app.modules.files import service as files_service
from app.modules.providers.models import ProviderConfig
from app.modules.usage.service import record_usage_event
from app.tools import ToolRuntimeContext


async def generate_image_to_s3(
    ctx: ToolRuntimeContext,
    *,
    prompt: str,
    size: str = "1024x1024",
) -> dict[str, Any]:
    """Generate an image via the configured provider and store it in private S3."""
    settings = ctx.tool_settings
    if not settings or not settings.image_provider_id:
        return {
            "status": "error",
            "detail": "Image generation provider is not configured in Settings > Search & Models.",
        }

    res = await ctx.db.execute(
        select(ProviderConfig).where(ProviderConfig.id == settings.image_provider_id)
    )
    prov = res.scalar_one_or_none()
    if prov is None or not prov.encrypted_api_key:
        return {"status": "error", "detail": "Configured image provider or API key is missing."}

    api_key = decrypt_secret(prov.encrypted_api_key, ctx.account_id)
    model_id = settings.image_model or (
        "gpt-image-1"
        if prov.provider_type in {"openai", "openai_compatible"}
        else "imagen-3.0-generate-002"
    )

    img_bytes: bytes | None = None
    if prov.provider_type in {"openai", "openai_compatible"}:
        base = prov.base_url or "https://api.openai.com/v1"
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                f"{base}/images/generations",
                headers={"Authorization": f"Bearer {api_key}"},
                json={"model": model_id, "prompt": prompt, "size": size, "n": 1},
            )
            if resp.status_code != 200:
                return {
                    "status": "error",
                    "detail": f"Image API error ({resp.status_code}): {resp.text[:300]}",
                }
            item = (resp.json().get("data") or [{}])[0]
            if item.get("b64_json"):
                img_bytes = base64.b64decode(item["b64_json"])
            elif item.get("url"):
                dl = await client.get(item["url"])
                if dl.status_code == 200:
                    img_bytes = dl.content
    elif prov.provider_type == "google":
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:predict",
                params={"key": api_key},
                json={"instances": [{"prompt": prompt}], "parameters": {"sampleCount": 1}},
            )
            if resp.status_code != 200:
                return {
                    "status": "error",
                    "detail": f"Gemini Imagen error ({resp.status_code}): {resp.text[:300]}",
                }
            preds = resp.json().get("predictions") or []
            if preds and preds[0].get("bytesBase64Encoded"):
                img_bytes = base64.b64decode(preds[0]["bytesBase64Encoded"])
    else:
        return {
            "status": "error",
            "detail": f"Provider '{prov.provider_type}' does not support image generation.",
        }

    if not img_bytes:
        return {"status": "error", "detail": "Image provider returned no image bytes."}

    stored = await files_service.save_uploaded_file(
        ctx.db,
        filename=f"generated_{uuid4().hex[:8]}.png",
        content_type="image/png",
        data=img_bytes,
        category="image",
    )
    await record_usage_event(
        ctx.db,
        provider_type=prov.provider_type,
        model_id=model_id,
        call_type="image",
        chat_id=ctx.chat_id,
        agent_id=ctx.agent_id,
    )

    artifact = {
        "id": str(uuid4()),
        "type": "image",
        "title": stored.filename,
        "content": prompt,
        "file_id": str(stored.id),
    }
    ctx.emitted_artifacts.append(artifact)
    return {
        "status": "ok",
        "file_id": str(stored.id),
        "filename": stored.filename,
        "download_path": f"/api/v1/files/{stored.id}/download",
    }

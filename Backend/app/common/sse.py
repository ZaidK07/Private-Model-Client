import json
from typing import Any


def format_sse(event: str, data: Any) -> str:
    """Serialize an event name and JSON payload into an SSE frame."""
    payload = json.dumps(data, default=str, ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"

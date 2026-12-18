import asyncio
import ipaddress
import socket
from urllib.parse import urlparse

from app.common.exceptions import ForbiddenError, ValidationError

_ALLOWED_SCHEMES = {"http", "https"}


def _is_disallowed_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


async def validate_public_url(url: str) -> str:
    """Validate that a URL uses HTTP(S) and resolves strictly to public IP addresses."""
    parsed = urlparse(url.strip())
    if parsed.scheme.lower() not in _ALLOWED_SCHEMES:
        raise ValidationError(f"Disallowed URL scheme: {parsed.scheme or 'none'}")
    if not parsed.hostname:
        raise ValidationError("URL must contain a valid hostname.")

    hostname = parsed.hostname.lower()
    if hostname in {"localhost", "localhost.localdomain"} or hostname.endswith(".local"):
        raise ForbiddenError("Blocked internal hostname access.")

    # Direct IP literal check
    try:
        if _is_disallowed_ip(hostname):
            raise ForbiddenError("Blocked non-public IP address.")
        return url.strip()
    except ValueError:
        pass

    loop = asyncio.get_running_loop()
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        infos = await loop.getaddrinfo(hostname, port)
    except socket.gaierror as exc:
        raise ValidationError(f"Could not resolve hostname '{hostname}'.") from exc

    if not infos:
        raise ValidationError(f"No DNS records found for '{hostname}'.")

    for _family, _type, _proto, _canon, sockaddr in infos:
        ip_str = sockaddr[0].split("%", 1)[0]
        if _is_disallowed_ip(ip_str):
            raise ForbiddenError("Blocked URL resolving to a private or reserved network address.")

    return url.strip()

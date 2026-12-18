import base64
import hashlib
import os
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.common.exceptions import ForbiddenError
from app.config import get_settings

_ENVELOPE_PREFIX = "v1"


def _derive_account_key(account_id: UUID) -> bytes:
    """Derive a per-account 256-bit AES key from MASTER_ENCRYPTION_KEY via HKDF-SHA256."""
    settings = get_settings()
    master_ikm = hashlib.sha256(settings.master_encryption_key.encode("utf-8")).digest()
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=b"pmc-byok-envelope-v1",
        info=account_id.bytes,
    )
    return hkdf.derive(master_ikm)


def encrypt_secret(plaintext: str, account_id: UUID) -> str:
    """Encrypt a sensitive string using AES-256-GCM bound to account_id AAD."""
    if not plaintext:
        raise ValueError("Cannot encrypt an empty secret.")
    key = _derive_account_key(account_id)
    nonce = os.urandom(12)
    aad = account_id.bytes
    ciphertext = AESGCM(key).encrypt(nonce, plaintext.encode("utf-8"), aad)
    nonce_b64 = base64.urlsafe_b64encode(nonce).decode("ascii")
    ct_b64 = base64.urlsafe_b64encode(ciphertext).decode("ascii")
    return f"{_ENVELOPE_PREFIX}:{nonce_b64}:{ct_b64}"


def decrypt_secret(envelope: str, account_id: UUID) -> str:
    """Decrypt a versioned AES-256-GCM envelope bound to account_id."""
    try:
        version, nonce_b64, ct_b64 = envelope.split(":", 2)
        if version != _ENVELOPE_PREFIX:
            raise ValueError("Unsupported encryption envelope version.")
        nonce = base64.urlsafe_b64decode(nonce_b64.encode("ascii"))
        ciphertext = base64.urlsafe_b64decode(ct_b64.encode("ascii"))
        key = _derive_account_key(account_id)
        plaintext = AESGCM(key).decrypt(nonce, ciphertext, account_id.bytes)
        return plaintext.decode("utf-8")
    except (ValueError, InvalidTag) as exc:
        raise ForbiddenError("Failed to decrypt secret for this account.") from exc


def mask_secret(value: str) -> str:
    """Return a non-reversible masked preview of a secret for UI display."""
    cleaned = value.strip()
    if len(cleaned) <= 8:
        return "••••" + cleaned[-2:] if len(cleaned) >= 2 else "••••"
    return f"{cleaned[:4]}••••{cleaned[-4:]}"

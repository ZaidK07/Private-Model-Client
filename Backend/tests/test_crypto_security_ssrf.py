from uuid import uuid4

import pytest

from app.common.crypto import decrypt_secret, encrypt_secret, mask_secret
from app.common.exceptions import ForbiddenError, ValidationError
from app.common.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.common.ssrf import validate_public_url


def test_argon2_password_hashing() -> None:
    hashed = hash_password("MySecretPassword99!")
    assert hashed.startswith("$argon2id$")
    assert verify_password("MySecretPassword99!", hashed) is True
    assert verify_password("WrongPassword", hashed) is False


def test_jwt_access_token_roundtrip() -> None:
    account_id = uuid4()
    token, expires_in = create_access_token(account_id)
    assert expires_in > 0
    assert decode_access_token(token) == account_id


def test_aes_gcm_envelope_bound_to_account_id() -> None:
    acc_a = uuid4()
    acc_b = uuid4()
    secret = "sk-proj-supersecretkey123456"

    envelope = encrypt_secret(secret, acc_a)
    assert secret not in envelope
    assert decrypt_secret(envelope, acc_a) == secret

    with pytest.raises(ForbiddenError):
        decrypt_secret(envelope, acc_b)

    assert mask_secret(secret) == "sk-p••••3456"


@pytest.mark.parametrize(
    "blocked_url",
    [
        "http://127.0.0.1:8000/admin",
        "http://localhost/secret",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/internal",
        "http://[::1]/loopback",
        "file:///etc/passwd",
        "ftp://example.com/file",
    ],
)
async def test_ssrf_blocks_private_and_disallowed_urls(blocked_url: str) -> None:
    with pytest.raises((ForbiddenError, ValidationError)):
        await validate_public_url(blocked_url)

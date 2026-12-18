from httpx import AsyncClient


async def test_auth_lifecycle_and_refresh_reuse_detection(client: AsyncClient) -> None:
    # Register first user (becomes admin)
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "founder@example.com",
            "display_name": "Founder",
            "password": "VeryStrongPassword1!",
        },
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["account"]["is_admin"] is True
    access_1 = data["access_token"]
    refresh_1 = data["refresh_token"]

    # Fetch profile + update global instructions
    me = await client.get(
        "/api/v1/accounts/me", headers={"Authorization": f"Bearer {access_1}"}
    )
    assert me.status_code == 200
    assert me.json()["email"] == "founder@example.com"

    patch = await client.patch(
        "/api/v1/accounts/me",
        headers={"Authorization": f"Bearer {access_1}"},
        json={"global_instructions": "Be concise and cite sources."},
    )
    assert patch.status_code == 200
    assert patch.json()["global_instructions"] == "Be concise and cite sources."

    # Rotate refresh token
    refreshed = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_1})
    assert refreshed.status_code == 200
    refresh_2 = refreshed.json()["refresh_token"]
    assert refresh_2 != refresh_1

    # Reusing already-rotated refresh_1 must trigger family revocation
    reuse = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_1})
    assert reuse.status_code == 401
    assert reuse.json()["code"] == "refresh_reuse_detected"

    # Subsequent use of refresh_2 must now fail because entire family was revoked
    after_reuse = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_2})
    assert after_reuse.status_code == 401


async def test_multi_user_session_isolation_via_api(client: AsyncClient) -> None:
    u1 = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "user1@example.com",
            "display_name": "User One",
            "password": "StrongPassword1!",
        },
    )
    u2 = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "user2@example.com",
            "display_name": "User Two",
            "password": "StrongPassword2!",
        },
    )
    assert u1.status_code == 201 and u2.status_code == 201
    t1 = u1.json()["access_token"]
    t2 = u2.json()["access_token"]

    s1 = await client.get("/api/v1/accounts/me/sessions", headers={"Authorization": f"Bearer {t1}"})
    s2 = await client.get("/api/v1/accounts/me/sessions", headers={"Authorization": f"Bearer {t2}"})
    assert s1.status_code == 200 and s2.status_code == 200
    assert len(s1.json()) == 1
    assert len(s2.json()) == 1
    assert s1.json()[0]["id"] != s2.json()[0]["id"]

    # User 2 cannot revoke User 1's session
    u1_session_id = s1.json()[0]["id"]
    revoke = await client.delete(
        f"/api/v1/accounts/me/sessions/{u1_session_id}",
        headers={"Authorization": f"Bearer {t2}"},
    )
    assert revoke.status_code == 404

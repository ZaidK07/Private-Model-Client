# Security Policy

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

If you discover a security vulnerability in PMC (Private Model Client), please report it privately using **GitHub Security Advisories**:

- https://github.com/ZaidK07/Private-Model-Client/security/advisories/new

Please include as much of the following detail as possible:
- Description of the vulnerability and potential impact
- Affected component(s) or endpoint(s)
- Step-by-step reproduction steps or a minimal proof of concept
- Any suggested remediation if known

We will acknowledge your report, investigate promptly, and coordinate disclosure once a fix is verified.

## Security Architecture Highlights

PMC is designed for multi-user self-hosted deployments with strict account isolation:
- **Password Security:** Passwords are hashed using Argon2id.
- **Session Management:** Short-lived JWT access tokens paired with rotating refresh tokens stored hashed in PostgreSQL with reuse-family revocation.
- **BYOK Envelope Encryption:** Provider API keys, search/extractor keys, and MCP auth headers are encrypted per account with AES-256-GCM using HKDF-SHA256 subkeys bound to `account_id` AAD.
- **Database Isolation:** Tenant-scoped ORM queries (`TenantMixin` with SQLAlchemy `do_orm_execute` and `before_flush` enforcement) backed by PostgreSQL Row-Level Security (RLS) policies.
- **SSRF Protection:** Web extraction (`Backend/app/common/ssrf.py`) blocks loopback, private, link-local, metadata, and non-HTTP(S) destinations across redirects.

## Production Deployment Checklist

Before exposing a PMC instance to users:
1. Replace `JWT_SECRET_KEY` and `MASTER_ENCRYPTION_KEY` in `Backend/.env` with strong random values generated via:
   ```bash
   python3 -c "import secrets; print(secrets.token_urlsafe(48))"
   ```
2. Change default object storage credentials (`S3_ACCESS_KEY`, `S3_SECRET_KEY`) and PostgreSQL credentials (`POSTGRES_PASSWORD`).
3. Set `DEBUG=false`, `APP_ENV=production`, and restrict `CORS_ORIGINS` to your production frontend origin over HTTPS.
4. Keep your S3 bucket **private**; PMC serves generated files and uploads only through authenticated presigned or proxied downloads.

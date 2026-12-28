# Guardian Financial Experts (GFE) — Security Audit Summary

## Implemented Controls
1. **Dynamic RBAC & Privilege Escalation Prevention:** Server-side `PermissionsGuard` and `RbacResolverService` enforce department, team, and self scopes independently of frontend UI. Users cannot modify their own roles, elevate their own role permissions, or delete system roles. Explicit `DENY` user overrides take precedence over inherited role grants.
2. **Authentication & Session Security:** `bcryptjs` (cost 12), short-lived JWT access tokens (15m), rotating refresh tokens stored hashed (SHA-256) in PostgreSQL with replay/reuse revocation, and brute-force account lockout (5 attempts / 15m).
3. **Field-Level Encryption:** Sensitive bank details and tax identifiers are encrypted at rest with AES-256-GCM (`CryptoService`) and gated behind the `employees.sensitive` permission.
4. **Attendance & Break Integrity:** Fresh check-in image SHA-256 hash unique constraint prevents image reuse. Serializable PostgreSQL transactions enforce simultaneous break limits across devices. Daily working deficits are isolated per date and never transferred.
5. **Network Agent Security:** Outbound-HTTPS only, HMAC-SHA256 signatures, timing-safe comparison, configurable timestamp replay window, and idempotency keys (`NetworkEvent.idempotencyKey`). Router outages report `NETWORK_UNKNOWN` instead of falsely marking employees on break.
6. **Decimal-Safe Payroll:** All salary, statutory, deduction, and net payable values use `decimal.js` and PostgreSQL `NUMERIC(14,2)` — zero floating-point arithmetic.
7. **Immutable Audit Trail:** All critical administrative mutations record `actorId`, `action`, `module`, `beforeData`, `afterData`, and `reason`.
8. **HTTP Hardening:** Helmet headers, strict CORS allowlist, `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`), and global rate limiting (`ThrottlerGuard`).

## Remaining Production Hardening Recommendations
- Enable TOTP MFA enrollment UI and require MFA for `SUPER_ADMIN`, `PAYROLL_MANAGER`, and `FINANCE_MANAGER`.
- Switch `STORAGE_DRIVER=s3` with encrypted MinIO/S3 buckets and lifecycle retention policies in production.
- Configure TLS termination (Nginx/Cloudflare) and set `COOKIE_SECURE=true`.
- Provision Redis + BullMQ workers for scheduled auto-disconnect grace expiry jobs across multi-replica API deployments.

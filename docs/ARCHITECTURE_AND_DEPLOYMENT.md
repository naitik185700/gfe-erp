# Guardian Financial Experts (GFE) — Enterprise ERP Architecture & Deployment Guide

## Stack Overview
- **Frontend (`apps/web`):** Next.js App Router + TypeScript + Tailwind CSS + Socket.IO Client
- **Backend (`apps/api`):** NestJS + TypeScript + Prisma ORM + PostgreSQL + Socket.IO + Swagger (`/api/docs`)
- **Shared Package (`packages/shared`):** Permission catalog, attendance state transitions, default policies, brand constants
- **Network Agent (`apps/network-agent`):** Authenticated outbound-HTTPS local monitoring agent (HMAC-SHA256 signed events; never exposes router admin credentials to the cloud)
- **Database (`prisma/schema.prisma`):** Normalized PostgreSQL 16 schema with `NUMERIC` decimal-safe payroll, policy versioning, idempotency keys, and immutable audit logs

## Environment Setup
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Populate strong secrets:
   - `JWT_ACCESS_SECRET` (64-byte hex)
   - `JWT_REFRESH_SECRET` (64-byte hex)
   - `ENCRYPTION_KEY` (32-byte hex for AES-256-GCM bank/tax encryption)
   - `SEED_SUPER_ADMIN_EMAIL` & `SEED_SUPER_ADMIN_PASSWORD` (never hardcoded)
3. Start PostgreSQL (local Postgres.app or Docker Compose):
   ```bash
   docker compose up -d postgres redis minio
   ```
4. Install, generate Prisma client, push/migrate, and seed:
   ```bash
   npm install
   npm run db:generate
   npm run db:push
   npm run db:seed
   ```

## Running Locally
```bash
npm run build
npm run dev:api   # http://localhost:4000/api/v1 (Swagger: /api/docs)
npm run dev:web   # http://localhost:3000
```

## Production Deployment (Docker Compose)
```bash
docker compose up --build -d
```
API container runs `prisma migrate deploy` automatically before starting the NestJS server.

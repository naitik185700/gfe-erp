# GFE Enterprise ERP — Phase 0 Complete Repository Audit & Gap Analysis

**Date:** 2026-12-31  
**HEAD Commit:** `a8f467b` (`origin/main` — clean working tree)  
**Production Domain:** `https://erp.guardianfinancialexperts.com` (Oracle Cloud Mumbai VM, Docker Compose + Nginx + Let's Encrypt)  
**Scope:** Read-only audit prior to Phases 1–8 implementation. No production data, migrations, or git history were modified.

---

## 1. Repository & Build Architecture

| Workspace | Stack | Purpose | Baseline Status |
|---|---|---|---|
| `packages/shared` | TypeScript | Shared constants, nav items, `DEFAULT_EXEMPT_EMAILS`, state transitions | `build:shared` **PASS** |
| `apps/api` | NestJS, Prisma ORM 5.22, PostgreSQL 16, Socket.IO, Decimal.js, PDFKit | REST API (`/api/v1`), Swagger (`/api/docs`), realtime gateway | `build:api` **PASS** |
| `apps/web` | Next.js 14.2.35 (App Router), React, Tailwind CSS, Lucide | Admin/HR/Employee ERP portal & installable PWA | `build:web` **PASS (27/27 routes)** |
| `apps/network-agent` | TypeScript | Legacy network agent workspace | Present (IP check retired in favor of GPS) |

**Automated Test Baseline:**
- `npm test` (`apps/api/src/erp-core.spec.ts`): **1 suite passed, 7/7 tests passed** (5.5s).
- Coverage gaps: No integration/e2e tests for GPS classification, break overrun, auto-lunch, post-20th recovery, RBAC route guards, or MFA.

---

## 2. Backend Inventory (`apps/api/src`)

**15 Feature Modules** (+ `common`, `prisma`, `realtime`):
- `auth` (`auth.controller.ts`, `auth.service.ts`, `jwt-auth.guard.ts`) — Login, refresh, logout, revoke-all-sessions, `/me`, `/profile`, `/profile/photo` (upload/view/delete).
- `rbac` — Dynamic roles, permissions, overrides, hierarchical scope resolver (`GLOBAL` / `OFFICE` / `DEPARTMENT` / `TEAM` / `SELF`).
- `org` — `employees`, `departments`, `teams`, `offices`.
- `attendance` — GPS + selfie check-in (SHA-256 reuse check), check-out, HR correction with reason, check-in photo streaming, live GPS heartbeat (`/location-status`), post-20th recovery & daily breakdown (`/my-recovery`).
- `breaks` — Serializable start/end breaks, 1:00 PM IST auto-lunch scheduler, exempt auto-resume timer, privacy-filtered active breaks & today's history.
- `wfh` — Individual WFH requests + bulk Saturday/occasional WFH.
- `leave` — Leave types, balances, applications, approval flow.
- `payroll` — Decimal-safe payroll engine, time-only API/PDF responses (currency stripped from all endpoints), dispute workflow.
- `dashboard` — Executive overview KPIs + clickable drill-down endpoints (`total`, `active`, `present`, `absent`, `onBreak`, `wfh`, `networkIssues`, `deficit`, `lateGrace`).
- `announcements` — HR/Super Admin broadcasts with Socket.IO push, DB notifications, and sound.
- `notifications` — Bell notifications, unread counts, mark-all-read.
- `activity` — Activity monitoring endpoints (minimal UI).
- `policies` — Attendance policy versioning.
- `network` — Office GPS geofence settings.
- `audit` — Immutable audit log recording.

**Endpoint Audit:**
- Total route/controller declarations counted: **121** (`@Controller`/`@Get`/`@Post`/`@Put`/`@Patch`/`@Delete`).
- `@RequirePermissions(...)` annotations: **82**.

---

## 3. Frontend Inventory (`apps/web/src/app`)

**Shared Components (`apps/web/src/components`):**
- `ErpShell.tsx` (362 lines) — Desktop sidebar, mobile drawer, header notifications, Socket.IO alerts.
- `BreakOverrunWatcher.tsx` — Repeating break warning notifications (skips `SUPER_ADMIN` + `DEFAULT_EXEMPT_EMAILS`).
- `LocationBreakWatcher.tsx` — 30s GPS heartbeat with indoor Wi-Fi/cell fallback & coarse-accuracy skip (skips `SUPER_ADMIN` + `DEFAULT_EXEMPT_EMAILS`).
- `PwaRegister.tsx` — Service worker registration & install prompt.

**Frontend Routes (5,605 total page lines):**

| Category | Route | Lines | Status |
|---|---|---:|---|
| Core | `/dashboard` | 413 | Functional (executive view; lacks dedicated employee workspace mode) |
| Core | `/profile` | 514 | Functional (photo upload, mobile edit, live GPS check; needs tabbed history/documents/security) |
| Core | `/login` | 128 | Functional (mobile hardened) |
| Core | `/announcements` | 187 | Functional (realtime push + chime) |
| HR & Org | `/employees` | 1,084 | Functional (monolithic; salary inputs removed) |
| HR & Org | `/departments` | 262 | Functional |
| HR & Org | `/teams` | 267 | Functional |
| HR & Org | `/roles` | 443 | Functional |
| Attendance | `/attendance` | 648 | Functional (selfie modal, breaks, overrun pop-up, post-20th recovery card + daily breakdown) |
| Attendance | `/breaks` | 207 | Functional (privacy-filtered) |
| Attendance | `/wfh` | 141 | Functional (individual + bulk Saturday WFH) |
| Attendance | `/leave` | 290 | Functional |
| Attendance | `/network` | 211 | Functional (Office GPS Location) |
| Payroll | `/payroll` | 94 | Functional (time-only) |
| Payroll | `/payslips` | 199 | Functional (HR/Super Admin only, time-only, Clear All Deductions) |
| Governance | `/audit` | 52 | Basic (needs search, filters, pagination, export) |
| Monitoring | `/activity` | 59 | Basic |
| Settings | `/settings/office` | 175 | Functional |
| Settings | `/settings/policies` | 174 | Functional |
| **Incomplete** | `/performance` | **13** | **Placeholder** |
| **Incomplete** | `/reports` | **13** | **Placeholder** |
| **Incomplete** | `/settings/integrations` | **15** | **Placeholder** |
| **Incomplete** | `/settings/system` | **16** | **Placeholder** |

---

## 4. Prisma Schema & Migrations Audit

- **Models:** **46** models, **15** enums in `prisma/schema.prisma`.
- **Migrations:** **No `prisma/migrations/` directory exists.** Repo currently deploys via `prisma db push`. Any future schema additions must be strictly additive or accompanied by a safe baseline migration (without modifying production data).
- **Existing Unused / Partially Wired Models (Reuse — Do NOT Duplicate!):**
  - `EmployeeDocument` — ready for Phase 3 Document Management & `/profile` Documents tab.
  - `EmployeeDevice` — ready for Phase 8 Device/Session Management.
  - `HolidayCalendar` — ready for Phase 3 Holiday Calendar.
  - `LeaveBalance` — ready for Phase 3 Leave Accrual Engine.
  - `PerformanceReview` — ready for Phase 3 Performance Reviews (`/performance`).
  - `User.mfaEnabled` & `User.mfaSecretEncrypted` — ready for Phase 8 TOTP MFA.

---

## 5. Gap Analysis Against Phases 1–8

| Phase | Existing Strength | Key Gaps |
|---|---|---|
| **1 — Employee Experience** | `/profile` with photo + GPS check; `/attendance` with live breaks & recovery | Dedicated employee workspace dashboard view, live working-time timer, break countdown timer, tabbed `/profile` (Attendance/Break/Leave/WFH history, Documents, Security) |
| **2 — Mobile UX** | Responsive sidebar drawer, PWA manifest & service worker | Mobile-first bottom navigation bar, full-screen selfie capture UX, responsive card-based mobile tables, dark mode, loading skeletons, consistent empty/error states |
| **3 — Enterprise HRMS** | Employees, Depts, Teams, Leave, WFH, Policies models exist | Wire `EmployeeDocument`, `HolidayCalendar`, `LeaveBalance` accrual, `PerformanceReview` (`/performance`), Shift management UI, Helpdesk/Grievance/Assets (only after schema review) |
| **4 — Smart Attendance Intelligence** | GPS accuracy allowance (`<=100m`), coarse skip (`>150m`), SHA-256 selfie dedup | Explicit confidence enum (`VERIFIED_INSIDE`, `VERIFIED_OUTSIDE`, `GPS_UNCERTAIN`, `GPS_UNAVAILABLE`, `GPS_SUSPICIOUS`, `NETWORK_UNKNOWN`), anomaly detection service, documented lunch-end GPS reacquisition workflow |
| **5 — Break Intelligence** | Auto-lunch at 1 PM IST, overrun watcher, exempt auto-resume, role privacy | Countdown timer UI, department break analytics, break compliance reports, repeated overrun detection |
| **6 — Recovery Analytics** | Post-20th visibility gate, no same-day offset, Mon–Fri HR / Mon–Sat staff, daily target, no tea-break OT | Forecasted completion date, insufficient recovery capacity alert, HR monthly recovery report |
| **7 — Reports & Analytics** | Clickable dashboard KPIs + Late Grace table | Full `/reports` dashboard with charts (attendance/punctuality/break/GPS/recovery trends) + Excel & PDF export endpoints |
| **8 — Enterprise Security** | Rotating refresh tokens, RBAC, AES-256-GCM encryption, audit logs, zero currency leaks | TOTP MFA endpoints + UI (reusing existing `User.mfa*` fields), recovery codes, active sessions/device UI (`/profile` Security tab), login anomaly detection, audit search/export |

---

## 6. Recommended Small-Batch Execution Plan

1. **Batch 1 (Phase 1 — High Impact, Zero Schema Change):** Upgrade `/profile` with tabs (Overview, Personal, Employment, Attendance History, Break History, Leave/WFH History, Account & Security/Active Sessions) + add live shift timer & break countdown card on `/dashboard`.
2. **Batch 2 (Phase 2 — Mobile-First UX, Zero Schema Change):** Add mobile bottom navigation bar, dark mode toggle, loading skeletons, responsive card-list fallbacks on mobile tables, and full-screen selfie capture on `/attendance`.
3. **Batch 3 (Phase 4 & 6 — Attendance & Recovery Intelligence, Zero Schema Change):** Add explicit GPS confidence classification (`VERIFIED_INSIDE` / `VERIFIED_OUTSIDE` / `GPS_UNCERTAIN` / `GPS_UNAVAILABLE` / `GPS_SUSPICIOUS` / `NETWORK_UNKNOWN`), attendance anomaly detection endpoint for HR, and forecasted recovery completion date + capacity alert.
4. **Batch 4 (Phase 3 — Reuse Existing Prisma Models, Zero Schema Change):** Wire `HolidayCalendar`, `LeaveBalance`, `EmployeeDocument`, and `PerformanceReview` (`/performance`).
5. **Batch 5 (Phase 7 — Reports & Exports):** Build `/reports` analytics dashboard + Excel/PDF exports (RBAC-protected, strictly time-only).
6. **Batch 6 (Phase 8 — Security & MFA):** Wire TOTP MFA + recovery codes + device/session revocation using existing `User.mfa*` & `UserSession` models.
7. **Batch 7 (Tests & Docs):** Add Jest integration tests covering GPS classification, recovery math, RBAC, and privacy rules; update changelog/security/deployment docs.

---

## 7. Non-Negotiable Rules Preserved
- Standard shift **10:30 AM – 6:00 PM IST** (`hr@guardianfinancialexperts.com` Mon–Fri, others Mon–Sat).
- Check-in **10:00–10:30 AM IST** (early check-in unlocked from the 20th).
- Pure GPS geofencing (no IP checks).
- Lunch auto-start at **1:00 PM IST**; GPS-off allowed only during **1:00–1:45 PM IST**.
- Afternoon **3:00 PM** break allowed without lunch; ending any break requires office GPS radius.
- Overtime only from early check-in or post-6:00 PM IST work (skipped breaks never count); no same-day deficit offset.
- **Zero salary or deduction currency (₹) amounts** anywhere in UI, API, or PDFs.
- Break names visible only to HR & Super Admin; GPS disconnect break details hidden from employees before the 20th.
- Exempt allowlist (`DEFAULT_EXEMPT_EMAILS` + `EXEMPT_USER_EMAILS`) preserved across frontend and backend.

# GFE Enterprise ERP — API Changes

## New Endpoints Added

### Offices & Shift Schedules (`apps/api/src/org/offices.controller.ts`)
- `GET /api/v1/offices` — List office locations with networks, employee count, and agent count.
- `POST /api/v1/offices` — Create office (`settings.manage`).
- `PATCH /api/v1/offices/:id` — Update office (`settings.manage`).
- `DELETE /api/v1/offices/:id` — Deactivate office if no active employees assigned (`settings.manage`).
- `GET /api/v1/shift-schedules` — List shift schedules.
- `POST /api/v1/shift-schedules` — Create shift schedule (`settings.manage`).
- `PATCH /api/v1/shift-schedules/:id` — Update shift schedule (`settings.manage`).

### Employees (`apps/api/src/org/employees.controller.ts`)
- `PATCH /api/v1/employees/:id` — Edit employee with org validation & circular reporting check (`employees.edit`).
- `POST /api/v1/employees/:id/devices` — Register employee device.
- `PATCH /api/v1/employees/:id/devices/:deviceId/authorize` — Authorize/deauthorize device (`devices.manage`).
- `DELETE /api/v1/employees/:id/devices/:deviceId` — Revoke employee device (`devices.manage`).

### RBAC (`apps/api/src/rbac/rbac.controller.ts`)
- `GET /api/v1/rbac/users` — List users with assigned roles and permission overrides (`roles.read`).

### Leave & Holidays (`apps/api/src/leave/leave.controller.ts`)
- `POST /api/v1/leave/types` — Create leave type (`leave.manage`).
- `PATCH /api/v1/leave/types/:id` — Update leave type (`leave.manage`).
- `GET /api/v1/leave/holidays` — List holidays (`leave.read`).
- `POST /api/v1/leave/holidays` — Add holiday (`leave.manage`).
- `DELETE /api/v1/leave/holidays/:id` — Delete holiday (`leave.manage`).
- `GET /api/v1/leave/balances` — Get employee leave balances (`leave.read`).

### Payroll (`apps/api/src/payroll/payroll.controller.ts`)
- `GET /api/v1/payroll/disputes` — List payroll disputes (`payroll.read`).
- `PATCH /api/v1/payroll/disputes/:id/resolve` — Resolve/reject dispute with audit log (`payroll.approve`).
- `PATCH /api/v1/payroll/payslips/:id/payment-status` — Validated `UNPAID` → `PROCESSING` → `PAID` transitions (`payroll.approve`).

## Security & Reliability Fixes
- `apps/api/src/common/prisma-exception.filter.ts` — Global Prisma exception filter (`P2002` → 409, `P2003` → 400, `P2025` → 404, `P2034` → 409).
- `apps/api/src/network/network.service.ts` — Fixed HMAC bypass when `signature` header is omitted; made MAC address lookup case-insensitive.
- `apps/api/src/org/employees.service.ts` — Collision-safe `GFE-XXXX` code generation; server-side FK validation; team-belongs-to-department check; circular reporting hierarchy check; last Super Admin offboarding protection; device revocation on offboard; `monthlySalary` gated behind `employees.sensitive` / `payroll.read`.
- `apps/api/src/org/departments.service.ts` — Prevent deactivating department with active employees or teams.
- `apps/api/src/org/teams.service.ts` — Validate department is active; prevent deactivating team with active members.
- `apps/api/src/leave/leave.service.ts` — Transaction-safe leave balance checks, pending reservation on apply, and used/pending settlement on approve/reject.
- `apps/web/src/lib/api.ts` — Single-flight automatic 401 refresh-token retry with loop prevention.

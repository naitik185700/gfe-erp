# GFE Enterprise ERP — Antigravity Handoff & Repository Audit

## 1. Repository & Environment Status

- **Workspace root:** `c:\Users\DELL\Desktop\ge erp\gfe-erp-main`
- **Git status:** Not initialized as a `.git` repository in this folder (`fatal: not a git repository`). No commits or remote are currently configured locally.
- **Node.js / npm:** `v26.15.1` / `11.21.3` (note: PowerShell blocks `npm.ps1`; use `npm.cmd`).
- **Dependencies (`node_modules`):** Not yet installed locally (`Test-Path node_modules` = `False`).
- **Environment file (`.env`):** Not yet created (`.env.example` exists).
- **Local database / Docker:** `docker` and `psql` commands are not available on PATH in the current environment.
- **Build & Test status:** Cannot execute build/jest/prisma generate until `node_modules` are installed.

## 2. Existing Monorepo Architecture

```text
gfe-erp-main/
├── packages/shared/       (@gfe/shared — permissions catalog, constants, transitions)
├── prisma/                (schema.prisma [1171 lines], seed.ts)
├── apps/api/              (@gfe/api — NestJS + Prisma + Socket.IO + decimal.js + pdfkit)
├── apps/web/              (@gfe/web — Next.js 14 App Router + TypeScript + Tailwind)
├── apps/network-agent/    (@gfe/network-agent — standalone network event agent)
└── docs/                  (ADMIN_USER_GUIDE.md, ARCHITECTURE_AND_DEPLOYMENT.md, SECURITY_AUDIT.md)
```

### Existing NestJS Modules
- `PrismaModule`, `CommonModule` (`CryptoService`, `StorageService`), `AuditModule`
- `RbacModule` (`RbacResolverService`, `RbacService`, `RbacController`, `PermissionsGuard`)
- `AuthModule` (`AuthService`, `AuthController`, `JwtAuthGuard`)
- `OrgModule` (`DepartmentsController/Service`, `TeamsController/Service`, `EmployeesController/Service`)
- `AttendanceModule`, `BreaksModule`, `WfhModule`, `LeaveModule`
- `NetworkModule`, `ActivityModule`, `PayrollModule`, `PoliciesModule`, `DashboardModule`, `RealtimeModule`

### Existing Next.js App Routes
- `/login`, `/dashboard`, `/employees`, `/departments`, `/teams`, `/roles`
- `/attendance`, `/breaks`, `/wfh`, `/leave`, `/network`, `/activity`
- `/payroll`, `/payslips`, `/performance`, `/reports`, `/audit`
- `/settings/office`, `/settings/policies`, `/settings/integrations`, `/settings/system`

## 3. Existing Completed Features (Verified by Code Inspection)

- **Prisma Schema:** Complete normalized schema covering Users, Sessions, Roles, Permissions (54 in shared catalog), RolePermissions, UserRoles, UserPermissionOverrides, Offices, Departments, Teams, Employees, DepartmentMember, TeamMember, ReportingRelationship, EmployeeTransfer, EmployeeDocument, EmployeeDevice, ShiftSchedule, HolidayCalendar, AttendancePolicy, AttendancePolicyVersion, OfficeNetwork, NetworkAgent, NetworkEvent, AttendanceSession, AttendanceBreak, AttendanceEvent, WFHApplication, WFHApproval, LeaveType, LeaveBalance, LeaveApplication, LeaveApproval, ActivitySession, ApplicationUsageSummary, PayrollStructure, EmployeeSalary, PayrollPeriod, PayrollRun, PayrollEntry, Payslip, PayrollDispute, PerformanceReview, AuditLog, Notification.
- **RBAC Core:** `RbacResolverService` supports `GLOBAL`, `OFFICE`, `DEPARTMENT`, `TEAM`, `SELF` scoping and user-level `ALLOW`/`DENY` overrides (DENY wins). `RbacService` blocks self-elevation and deleting system/in-use roles.
- **Crypto:** `CryptoService` implements AES-256-GCM field encryption and timing-safe HMAC-SHA256.
- **Payroll Core:** `computeEmployeePayroll()` uses `decimal.js` (no JS floating-point arithmetic).
- **Attendance Core:** `calculateDailyMetrics()` strictly isolates daily deficit and overtime.
- **Break Concurrency:** `BreaksService.startBreak()` uses a Prisma transaction with first-break eligibility, min-gap, quota, lunch uniqueness, and scoped simultaneous break limit checks.
- **Policy Versioning:** `PoliciesController.createVersion()` creates a new immutable `AttendancePolicyVersion` rather than overwriting historical records.
- **Unit Tests:** `apps/api/src/erp-core.spec.ts` contains 7 core unit tests (RBAC scoping, daily deficit isolation, decimal-safe payroll, crypto/HMAC).

## 4. Broken Integrations & Partial Edits Found

### Critical (Batch 1 — Employees, Departments & Teams)
1. **`apps/web/src/app/employees/page.tsx`:**
   - Missing `FormEvent` import.
   - `useEffect(load, [])` passes an async function directly (returns Promise).
   - `loadDepartments`, `loadTeams`, `loadShiftSchedules` are never invoked on mount.
   - Literal `$` characters inside JSX template strings: `{d.code} - ${d.name}` and `{t.code} - ${t.name}`.
   - Office dropdown is a hardcoded `TODO` placeholder with no state binding.
   - Shift Schedule dropdown has no `value`/`onChange` and is incorrectly disabled when no department is selected.
   - Reporting Manager dropdown is a hardcoded `TODO` placeholder with no state binding.
   - Department, Team, Employment Type selects lack `value` bindings.
   - `handleDepartmentChange` does not reset `teamId`.
   - `initialPassword` input has `disabled={form.initialPassword === undefined}`.
   - `isNaN(val)` called on `number | undefined`.
   - Missing Edit, Profile drawer/modal, Transfer, Offboarding, and Device Management UI.
2. **`apps/api/src/org/employees.controller.ts`:**
   - Duplicate `employmentType` property in `CreateEmployeeDto` (line 15 enum + line 26 string).
   - `@IsNumber()` used on line 27 without importing `IsNumber` from `class-validator`.
   - Missing `PATCH /employees/:id`, `GET /employees/meta/options` (or dedicated office/shift endpoints), and device management endpoints (`POST /employees/:id/devices`, `PATCH /employees/:id/devices/:deviceId/authorize`, `DELETE /employees/:id/devices/:deviceId`).
3. **`apps/api/src/org/employees.service.ts`:**
   - `create()` does not validate that `departmentId`, `teamId`, `officeId`, `shiftScheduleId`, or `reportingManagerId` exist/are active, nor that `team.departmentId === dto.departmentId`.
   - `create()` uses `tx.employee.count() + 1` for `employeeCode` which can collide on concurrent creates.
   - `create()` does not validate `initialPassword` when `createLoginAccount` is true.
   - `create()` / `findAll()` / `findOne()` do not gate `monthlySalary` behind `employees.sensitive` / `payroll.read`.
   - `transfer()` lacks RBAC check, department/team mismatch validation, and membership table updates (`DepartmentMember`, `TeamMember`).
   - `offboard()` does not revoke `EmployeeDevice` authorizations or end active memberships/reporting relationships.
   - Missing `update()`, device management methods, and `employee` profile aggregates (attendance overview, leave balances, audit logs).
4. **Departments & Teams Frontend (`apps/web/src/app/departments/page.tsx`, `apps/web/src/app/teams/page.tsx`):**
   - `departments/page.tsx` only supports basic create + list; lacks Edit, Deactivate, Head/HR/Shift/Policy assignment, filters, and team list.
   - `teams/page.tsx` is read-only; lacks Create, Edit, Deactivate, Leader assignment, Department filter, and member display.

### High Priority (Batch 2 — Auth, Error Handling & RBAC)
1. **`apps/web/src/lib/api.ts`:**
   - No automatic 401 access-token refresh via `POST /auth/refresh`.
   - No single-flight concurrency guard for simultaneous 401 responses.
   - No redirect/clear-state when refresh fails.
2. **`apps/api/src/main.ts`:**
   - No global Prisma exception filter (`P2002` → 409, `P2003` → 400, `P2025` → 404).
3. **`apps/api/src/rbac/`:**
   - `assignRoleToUser` and `createUserOverride` need duplicate/validation handling and safe last-Super-Admin protection.
   - Needs `GET /rbac/users` (or user listing with roles/overrides) for the Roles UI to assign roles and overrides cleanly.
4. **Other backend modules:**
   - `leave.service.ts`: `decide()` does not update `LeaveBalance` inside a transaction or check available balance on `apply()`; missing Leave Type & Holiday Calendar CRUD endpoints.
   - `attendance.service.ts`, `breaks.service.ts`, `wfh.service.ts`, `leave.service.ts`, `network.service.ts`: verify/wire RealtimeGateway events.
   - `network.service.ts`: verify HMAC signing secret vs hash verification (`secretHash` comment in line 119!).
   - `payroll.service.ts`: add dispute resolution endpoint, payment status transition validation, and ensure payroll locking immutability.

## 5. Recommended Implementation Sequence

1. **Batch 1:** Employees, Departments, Teams (fix DTOs, server validation, transactions, transfer/offboard/device APIs, office/shift endpoints, full frontend CRUD & drawers).
2. **Batch 2:** Auth token refresh, global Prisma exception filter, RBAC enhancements & interactive permission matrix UI.
3. **Batch 3:** Attendance webcam capture, HR correction, realtime events, break concurrency verification.
4. **Batch 4:** WFH approval chain UI/API, Leave balance transactions, Leave Types & Holiday Calendar CRUD.
5. **Batch 5:** Network office IP & agent registration, HMAC verification fix, Activity Monitoring.
6. **Batch 6:** Payroll salary config, run breakdown, disputes resolution, payment status transitions.
7. **Batch 7:** Versioned Policies UI, Performance, Reports (CSV/PDF), Office Settings, Integrations, System Settings.
8. **Batch 8:** Testing, security review, build verification, documentation updates.

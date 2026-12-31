# GFE API Changelog

## Batch 1 — Employee Experience (2026-12-31)

### New Endpoints
| Method | Endpoint | Auth / Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/auth/profile/history` | JWT (self-only) | Returns authenticated user's own last 30d attendance & breaks and last 20 leave & WFH requests. Masks `deficitMins` and hides `AUTO_DISCONNECT` breaks before the 20th for non-HR employees. Zero salary/₹ fields. |
| `GET` | `/api/v1/auth/sessions` | JWT (self-only) | Lists up to 20 recent `UserSession` records for the authenticated user (never exposes `refreshTokenHash`). Includes computed `isActive` boolean. |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | JWT (self-only) | Revokes a single session owned by the authenticated user. Returns `404` if session does not exist or belongs to another user. |
| `GET` | `/api/v1/attendance/my-workspace` | JWT + `attendance.read` | Returns authoritative `serverNow`, today's session state/timestamps, active break + limit, next eligible break, expected checkout timestamp, monthly attendance summary, recent leaves/WFH, and top 5 notifications. Zero salary/₹ fields. |

### Extended Endpoints (Backwards-Compatible)
| Method | Endpoint | Change |
|---|---|---|
| `GET` | `/api/v1/auth/profile` | Added `mfaEnabled` (boolean only — never secret), `lastLoginIp`, `employee.reportingManager`, `employee.emergencyContact`, and `employee.address`. Preserves strict exclusion of salary, bank, tax, and deduction currency fields. |

### Database Schema Changes
- **None.** All endpoints reuse existing Prisma models (`User`, `UserSession`, `Employee`, `ReportingRelationship`, `AttendanceSession`, `AttendanceBreak`, `LeaveApplication`, `WFHApplication`, `Notification`).

## Batch 2 — Mobile UX & Responsive Experience (2026-12-31)
- **No API changes.** All existing endpoints and Batch 1 contracts are preserved unchanged.
- **No database schema changes.**

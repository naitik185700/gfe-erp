# GFE ERP Test Report

## Batch 1 Verification — 2026-12-31

### Commands Executed & Actual Results
| Command | Result | Details |
|---|---|---|
| `npm run build:shared` | **PASS** | `tsc -p tsconfig.json` exited `0` |
| `npm run build:api` | **PASS** | `nest build` exited `0` |
| `npm test` | **PASS** | **1/1 suite passed, 10/10 tests passed** (6.42s) |
| `npm run build:web` | **PASS** | Next.js 14.2.35 compiled, type-checked, linted, generated **27/27** static routes |

### Unit Tests Executed (`apps/api/src/erp-core.spec.ts`)
1. Allows Department Head to access their own department
2. Blocks Department Head from accessing another department
3. Blocks Team Leader from deleting employees or accessing another team
4. Calculates Day 1 deficit and Day 2 overtime independently without carrying over
5. Computes monthly salary using exact decimal arithmetic (INR 20,000 example)
6. Round-trips AES-256-GCM encryption for bank/tax fields
7. Verifies timing-safe HMAC signatures
8. **[New]** Computes overtime strictly from early check-in and post-shift work (never skipped breaks)
9. **[New]** Enforces valid attendance break-state transitions and keeps exempt emails configured
10. **[New]** Blocks revoking another user session in `AuthService.revokeMySession`

### Not Executed / Remaining Notes
- Browser screenshots (desktop & mobile) were not captured in this headless CLI session; recommend verifying `/profile` and `/dashboard` visually in Chrome desktop + mobile viewport after restarting local dev servers.
- Not pushed to GitHub or deployed to Oracle Cloud (per Batch 1 instructions).

## Batch 2 Verification — 2026-12-31

| Command | Result | Details |
|---|---|---|
| `npm run build:shared` | **PASS** | `tsc -p tsconfig.json` exited `0` |
| `npm run build:api` | **PASS** | `nest build` exited `0` |
| `npm test` | **PASS** | **1/1 suite passed, 10/10 tests passed** (7.33s) |
| `npm run build:web` | **PASS** | Next.js 14.2.35 compiled, type-checked, linted, generated **27/27** static routes |

### Not Executed / Known Limitations
- Interactive browser screenshots across 360px/390px/430px/tablet/desktop viewports were not executed in this headless CLI session. Recommend visual spot-checking dark mode, bottom nav safe-area spacing, and full-screen selfie capture on Android Chrome & iPhone Safari before pushing.
- Not pushed to GitHub or deployed to Oracle Cloud (per Batch 2 instructions).

# Guardian Financial Experts (GFE) — Admin User Guide

## Initial Sign-In
1. Run `npm run db:seed` with `SEED_SUPER_ADMIN_EMAIL` and `SEED_SUPER_ADMIN_PASSWORD` set in `.env`.
2. Navigate to `http://localhost:3000/login` and sign in with the bootstrapped Super Admin account.

## Core Administrative Workflows
- **Roles & Permissions (`/roles`):** Create unlimited custom roles, assign scoped permissions (GLOBAL, OFFICE, DEPARTMENT, TEAM, SELF), and issue per-user ALLOW/DENY overrides.
- **Departments & Teams (`/departments`, `/teams`):** Manage all GFE departments (Management, HR, Sales, Marketing, Development, Finance, Legal, Operations, Customer Support) and create sub-teams with assigned leaders.
- **Employees (`/employees`):** Onboard employees (auto-generated `GFE-XXXX` IDs), transfer with full history, and offboard without deleting historical attendance or payroll data.
- **Smart Attendance & Breaks (`/attendance`, `/breaks`):** Enforce office Wi-Fi checks, fresh image check-ins, first-break eligibility (90m), minimum gap (60m), and transactional simultaneous break slot limits (default 2).
- **WFH Management (`/wfh`):** Approve or reject date-specific WFH applications. Approved WFH waives the office Wi-Fi restriction for that date only.
- **Network Attendance (`/network`):** Configure Airtel Fibre public IP allowlists and register local `network-agent` credentials.
- **Payroll & Payslips (`/payroll`, `/payslips`):** Run decimal-safe monthly payroll previews, approve & lock runs, and generate downloadable GFE-branded PDF payslips.
- **Versioned Policies (`/settings/policies`):** Publish new policy versions without mutating historical attendance or payroll calculations.
- **Audit Logs (`/audit`):** Inspect the immutable compliance log for all privileged actions.

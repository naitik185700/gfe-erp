export interface PermissionDefinition {
  code: string;
  module: string;
  action: string;
  description: string;
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  // Dashboard & Reports
  { code: 'dashboard.read', module: 'dashboard', action: 'read', description: 'View dashboard overview metrics' },
  { code: 'reports.read', module: 'reports', action: 'read', description: 'View analytical reports' },
  { code: 'reports.export', module: 'reports', action: 'export', description: 'Export ERP reports' },

  // Roles & Permissions (RBAC)
  { code: 'roles.read', module: 'roles', action: 'read', description: 'View roles and permission matrix' },
  { code: 'roles.create', module: 'roles', action: 'create', description: 'Create custom roles' },
  { code: 'roles.edit', module: 'roles', action: 'edit', description: 'Edit roles and assign permissions' },
  { code: 'roles.delete', module: 'roles', action: 'delete', description: 'Delete unused custom roles' },
  { code: 'roles.assign', module: 'roles', action: 'manage', description: 'Assign roles and overrides to users' },

  // Departments
  { code: 'departments.read', module: 'departments', action: 'read', description: 'View departments' },
  { code: 'departments.create', module: 'departments', action: 'create', description: 'Create departments' },
  { code: 'departments.edit', module: 'departments', action: 'edit', description: 'Edit departments and assign heads' },
  { code: 'departments.delete', module: 'departments', action: 'delete', description: 'Deactivate or delete departments' },

  // Teams
  { code: 'teams.read', module: 'teams', action: 'read', description: 'View teams' },
  { code: 'teams.create', module: 'teams', action: 'create', description: 'Create teams inside departments' },
  { code: 'teams.edit', module: 'teams', action: 'edit', description: 'Edit teams and assign team leaders' },
  { code: 'teams.delete', module: 'teams', action: 'delete', description: 'Deactivate teams' },

  // Employees
  { code: 'employees.read', module: 'employees', action: 'read', description: 'View employee profiles' },
  { code: 'employees.create', module: 'employees', action: 'create', description: 'Create/onboard employees' },
  { code: 'employees.edit', module: 'employees', action: 'edit', description: 'Edit employee records' },
  { code: 'employees.delete', module: 'employees', action: 'delete', description: 'Offboard/deactivate employees' },
  { code: 'employees.transfer', module: 'employees', action: 'manage', description: 'Transfer employees across departments/teams' },
  { code: 'employees.sensitive', module: 'employees', action: 'read', description: 'View restricted bank and tax details' },

  // Attendance
  { code: 'attendance.read', module: 'attendance', action: 'read', description: 'View attendance records' },
  { code: 'attendance.checkin', module: 'attendance', action: 'create', description: 'Perform check-in and check-out' },
  { code: 'attendance.correct', module: 'attendance', action: 'edit', description: 'Correct attendance records with reason' },
  { code: 'attendance.export', module: 'attendance', action: 'export', description: 'Export attendance logs' },

  // Breaks
  { code: 'breaks.read', module: 'breaks', action: 'read', description: 'View break logs and live slots' },
  { code: 'breaks.take', module: 'breaks', action: 'create', description: 'Start and end own breaks' },
  { code: 'breaks.approve', module: 'breaks', action: 'approve', description: 'Approve emergency break exceptions' },
  { code: 'breaks.manage', module: 'breaks', action: 'manage', description: 'Configure break policies' },

  // WFH
  { code: 'wfh.read', module: 'wfh', action: 'read', description: 'View WFH applications' },
  { code: 'wfh.apply', module: 'wfh', action: 'create', description: 'Apply for Work From Home' },
  { code: 'wfh.approve', module: 'wfh', action: 'approve', description: 'Approve or reject WFH applications' },

  // Leave
  { code: 'leave.read', module: 'leave', action: 'read', description: 'View leave balances and applications' },
  { code: 'leave.apply', module: 'leave', action: 'create', description: 'Apply for leave' },
  { code: 'leave.approve', module: 'leave', action: 'approve', description: 'Approve or reject leave requests' },
  { code: 'leave.manage', module: 'leave', action: 'manage', description: 'Configure leave types and balances' },

  // Network & Devices
  { code: 'network.read', module: 'network', action: 'read', description: 'View office networks and agent health' },
  { code: 'network.manage', module: 'network', action: 'manage', description: 'Configure office networks and agents' },
  { code: 'devices.manage', module: 'devices', action: 'manage', description: 'Authorize or revoke employee devices' },

  // Activity Monitoring
  { code: 'activity.read', module: 'activity', action: 'read', description: 'View activity summaries' },
  { code: 'activity.manage', module: 'activity', action: 'manage', description: 'Configure monitoring policies and approved apps' },

  // Payroll & Payslips
  { code: 'payroll.read', module: 'payroll', action: 'read', description: 'View salary structures and payroll runs' },
  { code: 'payroll.manage', module: 'payroll', action: 'manage', description: 'Configure employee salaries and generate payroll' },
  { code: 'payroll.approve', module: 'payroll', action: 'approve', description: 'Approve and lock payroll runs' },
  { code: 'payroll.export', module: 'payroll', action: 'export', description: 'Export payroll reports' },
  { code: 'payslips.read_own', module: 'payslips', action: 'read', description: 'View and download own payslips' },
  { code: 'payslips.read_all', module: 'payslips', action: 'read', description: 'View and download employee payslips' },

  // Performance
  { code: 'performance.read', module: 'performance', action: 'read', description: 'View performance reviews' },
  { code: 'performance.manage', module: 'performance', action: 'manage', description: 'Create and submit performance reviews' },

  // Settings, Policies & Audit Logs
  { code: 'policies.read', module: 'policies', action: 'read', description: 'View versioned business policies' },
  { code: 'policies.manage', module: 'policies', action: 'manage', description: 'Create new versioned policy updates' },
  { code: 'settings.manage', module: 'settings', action: 'manage', description: 'Manage office and system settings' },
  { code: 'audit.read', module: 'audit', action: 'read', description: 'View immutable audit logs' },
];

export const DEFAULT_ROLE_CODES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  HR_MANAGER: 'HR_MANAGER',
  DEPARTMENT_HEAD: 'DEPARTMENT_HEAD',
  TEAM_LEADER: 'TEAM_LEADER',
  EMPLOYEE: 'EMPLOYEE',
  FINANCE_MANAGER: 'FINANCE_MANAGER',
  ACCOUNTANT: 'ACCOUNTANT',
  PAYROLL_MANAGER: 'PAYROLL_MANAGER',
} as const;

export const ALLOWED_ATTENDANCE_TRANSITIONS: Record<string, string[]> = {
  NOT_CHECKED_IN: ['WORKING', 'WFH', 'ABSENT', 'ON_LEAVE'],
  WORKING: ['PENDING_DISCONNECT', 'ON_BREAK', 'ON_LUNCH', 'NETWORK_UNKNOWN', 'CHECKED_OUT'],
  WFH: ['ON_BREAK', 'ON_LUNCH', 'CHECKED_OUT'],
  PENDING_DISCONNECT: ['WORKING', 'ON_BREAK', 'NETWORK_UNKNOWN', 'CHECKED_OUT'],
  ON_BREAK: ['WORKING', 'WFH', 'NETWORK_UNKNOWN', 'CHECKED_OUT'],
  ON_LUNCH: ['WORKING', 'WFH', 'NETWORK_UNKNOWN', 'CHECKED_OUT'],
  NETWORK_UNKNOWN: ['WORKING', 'PENDING_DISCONNECT', 'ON_BREAK', 'CHECKED_OUT'],
  CHECKED_OUT: [],
  ABSENT: ['WORKING', 'WFH'],
  ON_LEAVE: [],
};

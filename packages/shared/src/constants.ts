export const BRAND = {
  name: 'Guardian Financial Experts',
  shortName: 'GFE',
  tagline: 'Enterprise ERP, HRMS, Smart Attendance & Payroll',
  logoPath: '/gfe-logo.avif',
  defaultTimezone: 'Asia/Kolkata',
  currency: 'INR',
  currencySymbol: '₹',
} as const;

export const DEFAULT_DEPARTMENTS = [
  { code: 'MGMT', name: 'Management', description: 'Executive leadership and governance' },
  { code: 'HR', name: 'Human Resources', description: 'People operations, talent, and compliance' },
  { code: 'SALES', name: 'Sales', description: 'Client acquisition and revenue growth' },
  { code: 'MKT', name: 'Marketing', description: 'Brand, SEO, content, and growth marketing' },
  { code: 'DEV', name: 'Development', description: 'Engineering, web, mobile, and QA' },
  { code: 'FIN', name: 'Finance', description: 'Financial planning, treasury, and controls' },
  { code: 'LEGAL', name: 'Legal', description: 'Regulatory compliance and corporate legal' },
  { code: 'OPS', name: 'Operations', description: 'Day-to-day enterprise operations' },
  { code: 'SUP', name: 'Customer Support', description: 'Client servicing and ticket resolution' },
] as const;

export const DEFAULT_POLICY = {
  scheduledPresenceMins: 450,
  requiredProductiveMins: 375,
  breaksPaid: true,
  lateGraceMins: 15,
  earlyExitGraceMins: 10,
  shortBreakCount: 2,
  shortBreakDurationMins: 15,
  lunchDurationMins: 45,
  firstBreakEligibilityMins: 90,
  minGapBetweenBreaksMins: 60,
  maxSimultaneousBreaks: 2,
  breakGracePeriodMins: 3,
  disconnectGraceMins: 5,
  idleThresholdMins: 15,
  idleGraceMins: 2,
  allowDeficitCarryForward: false,
  allowOvertimeOffset: false,
} as const;

export const DEFAULT_EXEMPT_EMAILS = [
  'naitik.it@guardianfinancialexperts.com',
  'harshika.it@guardianfinancialexperts.com',
  'shruti.yadav@guardianfinancialexperts.com',
] as const;

export const ADMIN_NAV_ITEMS = [
  { key: 'overview', label: 'Overview', href: '/dashboard', permission: 'dashboard.read' },
  { key: 'profile', label: 'My Profile', href: '/profile', permission: 'dashboard.read' },
  { key: 'announcements', label: 'Announcements', href: '/announcements', permission: 'dashboard.read' },
  { key: 'messages', label: 'Messages', href: '/messages', permission: 'dashboard.read' },
  { key: 'employees', label: 'Employees', href: '/employees', permission: 'employees.read' },
  { key: 'departments', label: 'Departments', href: '/departments', permission: 'departments.read' },
  { key: 'teams', label: 'Teams', href: '/teams', permission: 'teams.read' },
  { key: 'roles', label: 'Roles & Permissions', href: '/roles', permission: 'roles.read' },
  { key: 'attendance', label: 'Attendance', href: '/attendance', permission: 'attendance.read' },
  { key: 'network', label: 'Office GPS Location', href: '/network', permission: 'network.read' },
  { key: 'breaks', label: 'Break Management', href: '/breaks', permission: 'breaks.read' },
  { key: 'wfh', label: 'WFH Management', href: '/wfh', permission: 'wfh.read' },
  { key: 'leave', label: 'Leave Management', href: '/leave', permission: 'leave.read' },
  { key: 'activity', label: 'Activity Monitoring', href: '/activity', permission: 'activity.read' },
  { key: 'payroll', label: 'Payroll', href: '/payroll', permission: 'payroll.read' },
  { key: 'payslips', label: 'Payslips', href: '/payslips', permission: 'payslips.read_all' },
  { key: 'performance', label: 'Performance', href: '/performance', permission: 'performance.read' },
  { key: 'reports', label: 'Reports', href: '/reports', permission: 'reports.read' },
  { key: 'office-settings', label: 'Office Settings', href: '/settings/office', permission: 'settings.manage' },
  { key: 'policies', label: 'Attendance Policies', href: '/settings/policies', permission: 'policies.read' },
  { key: 'audit', label: 'Audit Logs', href: '/audit', permission: 'audit.read' },
  { key: 'integrations', label: 'Integrations', href: '/settings/integrations', permission: 'network.manage' },
  { key: 'system', label: 'System Settings', href: '/settings/system', permission: 'settings.manage' },
] as const;

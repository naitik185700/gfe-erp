import { PrismaClient, ScopeType } from '@prisma/client';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import {
  PERMISSION_CATALOG,
  DEFAULT_ROLE_CODES,
  DEFAULT_DEPARTMENTS,
  DEFAULT_POLICY,
} from '../packages/shared/src';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Guardian Financial Experts ERP database...');

  // 1. Seed Permission Catalog
  const permMap = new Map<string, string>();
  for (const perm of PERMISSION_CATALOG) {
    const record = await prisma.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, action: perm.action, description: perm.description },
      create: perm,
    });
    permMap.set(perm.code, record.id);
  }
  console.log(`Seeded ${permMap.size} permissions.`);

  // 2. Seed Default Roles
  const roleDefs: Array<{
    code: string;
    name: string;
    description: string;
    hierarchy: number;
    isSystem: boolean;
    isDefault?: boolean;
    permissions: Array<{ code: string; scope: ScopeType }>;
  }> = [
    {
      code: DEFAULT_ROLE_CODES.SUPER_ADMIN,
      name: 'Super Admin',
      description: 'Full unrestricted control over the entire Guardian Financial Experts ERP.',
      hierarchy: 1,
      isSystem: true,
      permissions: PERMISSION_CATALOG.map((p) => ({ code: p.code, scope: ScopeType.GLOBAL })),
    },
    {
      code: DEFAULT_ROLE_CODES.ADMIN,
      name: 'Admin',
      description: 'System administrator with broad operational access.',
      hierarchy: 10,
      isSystem: true,
      permissions: PERMISSION_CATALOG.filter((p) => p.code !== 'roles.delete').map((p) => ({
        code: p.code,
        scope: ScopeType.GLOBAL,
      })),
    },
    {
      code: DEFAULT_ROLE_CODES.HR_MANAGER,
      name: 'HR Manager',
      description: 'Manages employees, attendance corrections, leave, WFH, and onboarding.',
      hierarchy: 20,
      isSystem: true,
      permissions: [
        'dashboard.read', 'reports.read', 'departments.read', 'teams.read',
        'employees.read', 'employees.create', 'employees.edit', 'employees.transfer',
        'attendance.read', 'attendance.correct', 'attendance.export',
        'breaks.read', 'breaks.approve', 'breaks.manage',
        'wfh.read', 'wfh.approve',
        'leave.read', 'leave.approve', 'leave.manage',
        'network.read', 'devices.manage',
        'activity.read', 'performance.read', 'performance.manage',
        'payroll.read', 'payroll.manage', 'payslips.read_all',
        'policies.read', 'payslips.read_own',
      ].map((code) => ({ code, scope: ScopeType.GLOBAL })),
    },
    {
      code: DEFAULT_ROLE_CODES.DEPARTMENT_HEAD,
      name: 'Department Head',
      description: 'Scoped head of assigned department. Additional rights configurable by Super Admin.',
      hierarchy: 30,
      isSystem: true,
      permissions: [
        { code: 'dashboard.read', scope: ScopeType.DEPARTMENT },
        { code: 'departments.read', scope: ScopeType.DEPARTMENT },
        { code: 'teams.read', scope: ScopeType.DEPARTMENT },
        { code: 'employees.read', scope: ScopeType.DEPARTMENT },
        { code: 'attendance.read', scope: ScopeType.DEPARTMENT },
        { code: 'breaks.read', scope: ScopeType.DEPARTMENT },
        { code: 'wfh.read', scope: ScopeType.DEPARTMENT },
        { code: 'leave.read', scope: ScopeType.DEPARTMENT },
        { code: 'performance.read', scope: ScopeType.DEPARTMENT },
        { code: 'attendance.checkin', scope: ScopeType.SELF },
        { code: 'breaks.take', scope: ScopeType.SELF },
        { code: 'wfh.apply', scope: ScopeType.SELF },
        { code: 'leave.apply', scope: ScopeType.SELF },
        { code: 'payslips.read_own', scope: ScopeType.SELF },
      ],
    },
    {
      code: DEFAULT_ROLE_CODES.TEAM_LEADER,
      name: 'Team Leader',
      description: 'Scoped leader of assigned team(s). Additional rights configurable by Super Admin.',
      hierarchy: 40,
      isSystem: true,
      permissions: [
        { code: 'dashboard.read', scope: ScopeType.TEAM },
        { code: 'teams.read', scope: ScopeType.TEAM },
        { code: 'employees.read', scope: ScopeType.TEAM },
        { code: 'attendance.read', scope: ScopeType.TEAM },
        { code: 'breaks.read', scope: ScopeType.TEAM },
        { code: 'wfh.read', scope: ScopeType.TEAM },
        { code: 'leave.read', scope: ScopeType.TEAM },
        { code: 'attendance.checkin', scope: ScopeType.SELF },
        { code: 'breaks.take', scope: ScopeType.SELF },
        { code: 'wfh.apply', scope: ScopeType.SELF },
        { code: 'leave.apply', scope: ScopeType.SELF },
        { code: 'payslips.read_own', scope: ScopeType.SELF },
      ],
    },
    {
      code: DEFAULT_ROLE_CODES.FINANCE_MANAGER,
      name: 'Finance Manager',
      description: 'Oversees payroll liability, approvals, and financial exports.',
      hierarchy: 25,
      isSystem: true,
      permissions: [
        'dashboard.read', 'reports.read', 'reports.export',
        'payroll.read', 'payroll.approve', 'payroll.export',
        'payslips.read_all', 'payslips.read_own', 'audit.read',
      ].map((code) => ({ code, scope: ScopeType.GLOBAL })),
    },
    {
      code: DEFAULT_ROLE_CODES.ACCOUNTANT,
      name: 'Accountant',
      description: 'Reviews payroll runs and exports accounting statements.',
      hierarchy: 35,
      isSystem: true,
      permissions: [
        'dashboard.read', 'reports.read', 'payroll.read', 'payroll.export', 'payslips.read_own',
      ].map((code) => ({ code, scope: ScopeType.GLOBAL })),
    },
    {
      code: DEFAULT_ROLE_CODES.PAYROLL_MANAGER,
      name: 'Payroll Manager',
      description: 'Configures salary structures, runs monthly payroll, and generates payslips.',
      hierarchy: 25,
      isSystem: true,
      permissions: [
        'dashboard.read', 'reports.read', 'employees.read', 'employees.sensitive',
        'attendance.read', 'leave.read',
        'payroll.read', 'payroll.manage', 'payroll.export',
        'payslips.read_all', 'payslips.read_own',
      ].map((code) => ({ code, scope: ScopeType.GLOBAL })),
    },
    {
      code: DEFAULT_ROLE_CODES.EMPLOYEE,
      name: 'Employee',
      description: 'Standard self-service employee role.',
      hierarchy: 100,
      isSystem: true,
      isDefault: true,
      permissions: [
        'dashboard.read', 'attendance.read', 'attendance.checkin',
        'breaks.read', 'breaks.take', 'wfh.read', 'wfh.apply',
        'leave.read', 'leave.apply', 'payslips.read_own',
      ].map((code) => ({ code, scope: ScopeType.SELF })),
    },
  ];

  const roleMap = new Map<string, string>();
  for (const r of roleDefs) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description, hierarchy: r.hierarchy },
      create: {
        code: r.code,
        name: r.name,
        description: r.description,
        hierarchy: r.hierarchy,
        isSystem: r.isSystem,
        isDefault: r.isDefault ?? false,
      },
    });
    roleMap.set(r.code, role.id);

    for (const p of r.permissions) {
      const permId = permMap.get(p.code);
      if (!permId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
        update: {},
        create: { roleId: role.id, permissionId: permId, scopeType: p.scope },
      });
    }
  }
  console.log(`Seeded ${roleMap.size} default roles.`);

  // 3. Seed Primary Office & Airtel Fibre Network
  const office = await prisma.office.upsert({
    where: { code: 'GFE-HQ' },
    update: {},
    create: {
      code: 'GFE-HQ',
      name: 'Guardian Financial Experts HQ',
      city: 'India',
      timezone: 'Asia/Kolkata',
    },
  });

  const existingNetwork = await prisma.officeNetwork.findFirst({ where: { officeId: office.id } });
  if (!existingNetwork) {
    await prisma.officeNetwork.create({
      data: {
        officeId: office.id,
        name: 'Airtel Fibre Primary',
        ispName: 'Airtel',
        allowedPublicIps: [],
        routerType: 'AGENT_MANAGED',
      },
    });
  }

  // 4. Seed Default Shift Schedule (10:30 AM - 6:00 PM IST, Mon-Sat)
  const shift = await prisma.shiftSchedule.upsert({
    where: { name: 'Standard Day Shift (10:30 AM – 6:00 PM IST)' },
    update: {
      officeStartTime: '10:30',
      officeEndTime: '18:00',
      scheduledPresenceMins: 450,
      requiredProductiveMins: 375,
    },
    create: {
      name: 'Standard Day Shift (10:30 AM – 6:00 PM IST)',
      officeStartTime: '10:30',
      officeEndTime: '18:00',
      scheduledPresenceMins: 450,
      requiredProductiveMins: 375,
      breaksPaid: DEFAULT_POLICY.breaksPaid,
      lateGraceMins: DEFAULT_POLICY.lateGraceMins,
      earlyExitGraceMins: DEFAULT_POLICY.earlyExitGraceMins,
      halfDayThresholdMins: 225,
      workingDays: [1, 2, 3, 4, 5, 6],
      isDefault: true,
    },
  });

  // 5. Seed Default Versioned Attendance Policy
  const policy = await prisma.attendancePolicy.upsert({
    where: { name: 'GFE Default Enterprise Policy' },
    update: {},
    create: {
      name: 'GFE Default Enterprise Policy',
      officeId: office.id,
      isDefault: true,
      description: 'Default versioned policy for attendance, breaks, WFH, activity, and payroll.',
    },
  });

  await prisma.attendancePolicyVersion.upsert({
    where: { policyId_versionNumber: { policyId: policy.id, versionNumber: 1 } },
    update: {},
    create: {
      policyId: policy.id,
      versionNumber: 1,
      isActive: true,
      changeReason: 'Initial baseline policy',
    },
  });

  // 6. Seed Default Departments
  for (const dept of DEFAULT_DEPARTMENTS) {
    await prisma.department.upsert({
      where: { code: dept.code },
      update: {},
      create: {
        code: dept.code,
        name: dept.name,
        description: dept.description,
        shiftScheduleId: shift.id,
        attendancePolicyId: policy.id,
      },
    });
  }

  // 7. Seed Default Leave Types
  const leaveTypes = [
    { code: 'CL', name: 'Casual Leave', isPaid: true, annualEntitlement: 12, accrualPerMonth: 1, maxCarryForward: 0 },
    { code: 'SL', name: 'Sick Leave', isPaid: true, annualEntitlement: 10, accrualPerMonth: 0.83, maxCarryForward: 0 },
    { code: 'EL', name: 'Earned Leave', isPaid: true, annualEntitlement: 15, accrualPerMonth: 1.25, maxCarryForward: 15, encashable: true },
    { code: 'LWP', name: 'Unpaid Leave', isPaid: false, annualEntitlement: 0, accrualPerMonth: 0, maxCarryForward: 0 },
    { code: 'EMG', name: 'Emergency Leave', isPaid: true, annualEntitlement: 3, accrualPerMonth: 0, maxCarryForward: 0 },
    { code: 'ML', name: 'Maternity Leave', isPaid: true, annualEntitlement: 182, accrualPerMonth: 0, maxCarryForward: 0, requiresDocument: true },
    { code: 'PL', name: 'Paternity Leave', isPaid: true, annualEntitlement: 15, accrualPerMonth: 0, maxCarryForward: 0 },
  ];
  for (const lt of leaveTypes) {
    await prisma.leaveType.upsert({
      where: { code: lt.code },
      update: {},
      create: lt,
    });
  }

  // 8. Seed Default Payroll Structure
  await prisma.payrollStructure.upsert({
    where: { name: 'Standard Indian Monthly Structure' },
    update: {},
    create: {
      name: 'Standard Indian Monthly Structure',
      description: 'Default breakdown: 50% Basic, 20% HRA, 30% Allowances.',
      isDefault: true,
      components: [
        { code: 'BASIC', name: 'Basic Salary', type: 'EARNING', calcMode: 'PERCENT_OF_GROSS', value: 50 },
        { code: 'HRA', name: 'House Rent Allowance', type: 'EARNING', calcMode: 'PERCENT_OF_GROSS', value: 20 },
        { code: 'ALLOW', name: 'Special Allowance', type: 'EARNING', calcMode: 'PERCENT_OF_GROSS', value: 30 },
        { code: 'PF', name: 'Provident Fund (Employee)', type: 'STATUTORY', calcMode: 'PERCENT_OF_BASIC', value: 12 },
        { code: 'ESI', name: 'ESI (Employee)', type: 'STATUTORY', calcMode: 'PERCENT_OF_GROSS', value: 0.75 },
        { code: 'PT', name: 'Professional Tax', type: 'STATUTORY', calcMode: 'FIXED', value: 200 },
      ],
    },
  });

  // 9. Optional Super Admin bootstrap via environment variable (NEVER hardcoded)
  const adminEmail = process.env.SEED_SUPER_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_SUPER_ADMIN_PASSWORD;
  const adminName = process.env.SEED_SUPER_ADMIN_NAME || 'GFE Super Administrator';

  if (adminEmail && adminPassword) {
    const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail.toLowerCase() } });
    if (!existingAdmin) {
      const passwordHash = await bcrypt.hash(adminPassword, 12);
      const user = await prisma.user.create({
        data: {
          email: adminEmail.toLowerCase(),
          passwordHash,
          isActive: true,
        },
      });
      await prisma.userRole.create({
        data: {
          userId: user.id,
          roleId: roleMap.get(DEFAULT_ROLE_CODES.SUPER_ADMIN)!,
          scopeType: ScopeType.GLOBAL,
        },
      });
      await prisma.employee.create({
        data: {
          employeeCode: 'GFE-0001',
          userId: user.id,
          fullName: adminName,
          officialEmail: adminEmail.toLowerCase(),
          designation: 'Super Administrator',
          joiningDate: new Date(),
          officeId: office.id,
          shiftScheduleId: shift.id,
        },
      });
      console.log(`Created initial Super Admin user for ${adminEmail}.`);
    } else {
      console.log(`Super Admin ${adminEmail} already exists; skipping.`);
    }
  } else {
    const tempHint = crypto.randomBytes(4).toString('hex');
    console.log(
      `[INFO] Set SEED_SUPER_ADMIN_EMAIL and SEED_SUPER_ADMIN_PASSWORD to bootstrap Super Admin (skipped, ref: ${tempHint}).`,
    );
  }

  console.log('Database seeding completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

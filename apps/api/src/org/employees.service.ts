import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EmployeeStatus, EmploymentType, ScopeType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { AuditService } from '../audit/audit.service';
import { RbacResolverService } from '../rbac/rbac-resolver.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';

export interface CreateEmployeeInput {
  fullName: string;
  officialEmail: string;
  mobileNumber?: string;
  designation?: string;
  employmentType?: EmploymentType;
  joiningDate: string;
  departmentId?: string;
  teamId?: string;
  officeId?: string;
  shiftScheduleId?: string;
  reportingManagerId?: string;
  bankDetails?: Record<string, unknown>;
  taxInfo?: Record<string, unknown>;
  createLoginAccount?: boolean;
  initialPassword?: string;
  monthlySalary?: number;
}

export interface UpdateEmployeeInput {
  fullName?: string;
  mobileNumber?: string | null;
  designation?: string | null;
  employmentType?: EmploymentType;
  status?: EmployeeStatus;
  joiningDate?: string;
  departmentId?: string | null;
  teamId?: string | null;
  officeId?: string | null;
  shiftScheduleId?: string | null;
  reportingManagerId?: string | null;
  monthlySalary?: number | null;
  bankDetails?: Record<string, unknown>;
  taxInfo?: Record<string, unknown>;
}

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly rbac: RbacResolverService,
  ) {}

  async findAll(
    user: AuthenticatedUser,
    filters: { departmentId?: string; teamId?: string; status?: EmployeeStatus; search?: string },
  ) {
    const canViewSensitive = this.rbac.hasPermission(user, 'employees.sensitive');
    const canViewSalary = canViewSensitive || this.rbac.hasPermission(user, 'payroll.read');
    const q = filters.search?.trim();

    const employees = await this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
        ...(filters.teamId ? { teamId: filters.teamId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(q
          ? {
              OR: [
                { fullName: { contains: q, mode: 'insensitive' } },
                { officialEmail: { contains: q, mode: 'insensitive' } },
                { employeeCode: { contains: q, mode: 'insensitive' } },
                { designation: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { employeeCode: 'asc' },
      include: {
        department: { select: { id: true, name: true, code: true } },
        team: { select: { id: true, name: true, code: true } },
        office: { select: { id: true, name: true, code: true } },
        shiftSchedule: { select: { id: true, name: true, officeStartTime: true, officeEndTime: true } },
        managerRelations: {
          where: { endedAt: null, isPrimary: true },
          take: 1,
          include: { manager: { select: { id: true, fullName: true, employeeCode: true, designation: true } } },
        },
        _count: { select: { devices: { where: { revokedAt: null } } } },
      },
    });

    return employees
      .filter((e) => this.rbac.canAccessEmployee(user, 'employees.read', e))
      .map((e) => ({
        ...this.sanitizeEmployee(e, canViewSensitive, canViewSalary),
        canEdit: this.rbac.canAccessEmployee(user, 'employees.edit', e),
        canDelete: this.rbac.canAccessEmployee(user, 'employees.delete', e),
      }));
  }

  async findOne(user: AuthenticatedUser, id: string) {
    const emp = await this.prisma.employee.findUnique({
      where: { id },
      include: {
        department: true,
        team: true,
        office: true,
        shiftSchedule: true,
        devices: { orderBy: { createdAt: 'desc' } },
        transferHistory: { orderBy: { effectiveDate: 'desc' } },
        managerRelations: {
          where: { endedAt: null },
          include: { manager: { select: { id: true, fullName: true, employeeCode: true, designation: true } } },
        },
        leaveBalances: {
          where: { year: new Date().getUTCFullYear() },
          include: { leaveType: { select: { id: true, code: true, name: true, isPaid: true } } },
        },
        attendanceSessions: {
          orderBy: { workDate: 'desc' },
          take: 10,
          select: {
            id: true,
            workDate: true,
            state: true,
            method: true,
            checkInAt: true,
            checkOutAt: true,
            productiveMins: true,
            deficitMins: true,
            overtimeMins: true,
          },
        },
      },
    });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');
    if (!this.rbac.canAccessEmployee(user, 'employees.read', emp)) {
      throw new ForbiddenException('Not authorized to view this employee');
    }

    const canViewSensitive = this.rbac.hasPermission(user, 'employees.sensitive');
    const canViewSalary = canViewSensitive || this.rbac.hasPermission(user, 'payroll.read');

    const auditLogs = this.rbac.hasPermission(user, 'audit.read')
      ? await this.prisma.auditLog.findMany({
          where: { entityType: 'Employee', entityId: id },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            actorEmail: true,
            action: true,
            reason: true,
            createdAt: true,
          },
        })
      : [];

    const payrollEntries = canViewSalary
      ? await this.prisma.payrollEntry.findMany({
          where: { employeeId: id },
          orderBy: [{ periodYear: 'desc' }, { periodMonth: 'desc' }],
          take: 6,
          select: {
            id: true,
            periodYear: true,
            periodMonth: true,
            grossEarnings: true,
            totalDeductions: true,
            netPayable: true,
            status: true,
          },
        })
      : [];

    return {
      ...this.sanitizeEmployee(emp, canViewSensitive, canViewSalary),
      auditLogs,
      payrollEntries,
    };
  }

  async create(user: AuthenticatedUser, dto: CreateEmployeeInput) {
    const departmentId = dto.departmentId?.trim() || undefined;
    const teamId = dto.teamId?.trim() || undefined;
    const officeId = dto.officeId?.trim() || undefined;
    const shiftScheduleId = dto.shiftScheduleId?.trim() || undefined;
    const reportingManagerId = dto.reportingManagerId?.trim() || undefined;

    if (departmentId && !this.rbac.canAccessDepartment(user, 'employees.create', departmentId)) {
      throw new ForbiddenException('Not authorized to add employees to this department');
    }

    if (dto.createLoginAccount && (!dto.initialPassword || dto.initialPassword.length < 8)) {
      throw new BadRequestException('Initial password must be at least 8 characters when creating a login account');
    }

    if ((dto.bankDetails || dto.taxInfo) && !this.rbac.hasPermission(user, 'employees.sensitive')) {
      throw new ForbiddenException('Not authorized to set sensitive bank or tax information');
    }

    const email = dto.officialEmail.trim().toLowerCase();
    const exists = await this.prisma.employee.findUnique({ where: { officialEmail: email } });
    if (exists) throw new ConflictException('Employee with this official email already exists');

    if (dto.createLoginAccount) {
      const userExists = await this.prisma.user.findUnique({ where: { email } });
      if (userExists) throw new ConflictException('A login user with this email already exists');
    }

    // Server-side validation of all organizational foreign keys
    await this.validateOrgAssignments({
      departmentId,
      teamId,
      officeId,
      shiftScheduleId,
      reportingManagerId,
    });

    const employmentTypeEnum = dto.employmentType ?? EmploymentType.FULL_TIME;
    const joiningDate = new Date(dto.joiningDate);
    if (Number.isNaN(joiningDate.getTime())) {
      throw new BadRequestException('Invalid joining date');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      // Collision-safe sequential employee code generation
      const lastEmp = await tx.employee.findFirst({
        where: { employeeCode: { startsWith: 'GFE-' } },
        orderBy: { employeeCode: 'desc' },
        select: { employeeCode: true },
      });
      const lastNum = lastEmp ? parseInt(lastEmp.employeeCode.replace('GFE-', ''), 10) || 0 : 0;
      const employeeCode = `GFE-${String(lastNum + 1).padStart(4, '0')}`;

      let userId: string | null = null;
      if (dto.createLoginAccount && dto.initialPassword) {
        const passwordHash = await bcrypt.hash(dto.initialPassword, 12);
        const loginUser = await tx.user.create({
          data: { email, passwordHash, isActive: true },
        });
        userId = loginUser.id;
        const empRole = await tx.role.findUnique({ where: { code: 'EMPLOYEE' } });
        if (empRole) {
          await tx.userRole.create({
            data: { userId, roleId: empRole.id, scopeType: ScopeType.SELF, assignedById: user.id },
          });
        }
      }

      const employee = await tx.employee.create({
        data: {
          employeeCode,
          userId,
          fullName: dto.fullName.trim(),
          officialEmail: email,
          mobileNumber: dto.mobileNumber?.trim() || null,
          designation: dto.designation?.trim() || null,
          employmentType: employmentTypeEnum,
          status: EmployeeStatus.ACTIVE,
          joiningDate,
          departmentId: departmentId ?? null,
          teamId: teamId ?? null,
          officeId: officeId ?? null,
          shiftScheduleId: shiftScheduleId ?? null,
          monthlySalary: dto.monthlySalary !== undefined ? dto.monthlySalary : null,
          bankDetailsEncrypted: dto.bankDetails ? this.crypto.encrypt(JSON.stringify(dto.bankDetails)) : null,
          taxInfoEncrypted: dto.taxInfo ? this.crypto.encrypt(JSON.stringify(dto.taxInfo)) : null,
        },
        include: {
          department: { select: { id: true, name: true, code: true } },
          team: { select: { id: true, name: true, code: true } },
          office: { select: { id: true, name: true, code: true } },
          shiftSchedule: { select: { id: true, name: true, officeStartTime: true, officeEndTime: true } },
        },
      });

      if (departmentId) {
        await tx.departmentMember.create({
          data: { departmentId, employeeId: employee.id, isPrimary: true },
        });
      }
      if (teamId) {
        await tx.teamMember.create({
          data: { teamId, employeeId: employee.id, isPrimary: true },
        });
      }
      if (reportingManagerId) {
        await tx.reportingRelationship.create({
          data: { employeeId: employee.id, managerId: reportingManagerId, isPrimary: true },
        });
      }

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'EMPLOYEE_CREATED',
          module: 'employees',
          entityType: 'Employee',
          entityId: employee.id,
          afterData: {
            employeeCode,
            fullName: employee.fullName,
            officialEmail: email,
            departmentId: departmentId ?? null,
            teamId: teamId ?? null,
            officeId: officeId ?? null,
            shiftScheduleId: shiftScheduleId ?? null,
            reportingManagerId: reportingManagerId ?? null,
            employmentType: employmentTypeEnum,
            loginAccountCreated: Boolean(userId),
          },
        },
        tx,
      );

      return employee;
    });

    const canViewSensitive = this.rbac.hasPermission(user, 'employees.sensitive');
    const canViewSalary = canViewSensitive || this.rbac.hasPermission(user, 'payroll.read');
    return this.sanitizeEmployee(created, canViewSensitive, canViewSalary);
  }

  async update(user: AuthenticatedUser, id: string, dto: UpdateEmployeeInput) {
    const existing = await this.prisma.employee.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) throw new NotFoundException('Employee not found');
    if (!this.rbac.canAccessEmployee(user, 'employees.edit', existing)) {
      throw new ForbiddenException('Not authorized to edit this employee');
    }

    if ((dto.bankDetails || dto.taxInfo) && !this.rbac.hasPermission(user, 'employees.sensitive')) {
      throw new ForbiddenException('Not authorized to modify sensitive bank or tax information');
    }

    const nextDeptId = dto.departmentId !== undefined ? (dto.departmentId || undefined) : (existing.departmentId ?? undefined);
    const nextTeamId = dto.teamId !== undefined ? (dto.teamId || undefined) : (existing.teamId ?? undefined);

    await this.validateOrgAssignments({
      departmentId: nextDeptId,
      teamId: nextTeamId,
      officeId: dto.officeId !== undefined ? (dto.officeId || undefined) : undefined,
      shiftScheduleId: dto.shiftScheduleId !== undefined ? (dto.shiftScheduleId || undefined) : undefined,
      reportingManagerId: dto.reportingManagerId !== undefined ? (dto.reportingManagerId || undefined) : undefined,
      selfEmployeeId: id,
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id },
        data: {
          ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
          ...(dto.mobileNumber !== undefined ? { mobileNumber: dto.mobileNumber } : {}),
          ...(dto.designation !== undefined ? { designation: dto.designation } : {}),
          ...(dto.employmentType !== undefined ? { employmentType: dto.employmentType } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.joiningDate !== undefined ? { joiningDate: new Date(dto.joiningDate) } : {}),
          ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId || null } : {}),
          ...(dto.teamId !== undefined ? { teamId: dto.teamId || null } : {}),
          ...(dto.officeId !== undefined ? { officeId: dto.officeId || null } : {}),
          ...(dto.shiftScheduleId !== undefined ? { shiftScheduleId: dto.shiftScheduleId || null } : {}),
          ...(dto.monthlySalary !== undefined ? { monthlySalary: dto.monthlySalary } : {}),
          ...(dto.bankDetails ? { bankDetailsEncrypted: this.crypto.encrypt(JSON.stringify(dto.bankDetails)) } : {}),
          ...(dto.taxInfo ? { taxInfoEncrypted: this.crypto.encrypt(JSON.stringify(dto.taxInfo)) } : {}),
        },
        include: {
          department: { select: { id: true, name: true, code: true } },
          team: { select: { id: true, name: true, code: true } },
          office: { select: { id: true, name: true, code: true } },
          shiftSchedule: { select: { id: true, name: true, officeStartTime: true, officeEndTime: true } },
        },
      });

      if (dto.reportingManagerId !== undefined) {
        await tx.reportingRelationship.updateMany({
          where: { employeeId: id, isPrimary: true, endedAt: null },
          data: { endedAt: new Date() },
        });
        if (dto.reportingManagerId) {
          await tx.reportingRelationship.upsert({
            where: { employeeId_managerId: { employeeId: id, managerId: dto.reportingManagerId } },
            create: { employeeId: id, managerId: dto.reportingManagerId, isPrimary: true },
            update: { isPrimary: true, endedAt: null, effectiveAt: new Date() },
          });
        }
      }

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'EMPLOYEE_UPDATED',
          module: 'employees',
          entityType: 'Employee',
          entityId: id,
          beforeData: {
            fullName: existing.fullName,
            designation: existing.designation,
            departmentId: existing.departmentId,
            teamId: existing.teamId,
            officeId: existing.officeId,
            status: existing.status,
          },
          afterData: {
            fullName: emp.fullName,
            designation: emp.designation,
            departmentId: emp.departmentId,
            teamId: emp.teamId,
            officeId: emp.officeId,
            status: emp.status,
          },
        },
        tx,
      );

      return emp;
    });

    const canViewSensitive = this.rbac.hasPermission(user, 'employees.sensitive');
    const canViewSalary = canViewSensitive || this.rbac.hasPermission(user, 'payroll.read');
    return this.sanitizeEmployee(updated, canViewSensitive, canViewSalary);
  }

  async transfer(
    user: AuthenticatedUser,
    id: string,
    dto: {
      toDepartmentId?: string;
      toTeamId?: string;
      toDesignation?: string;
      reason: string;
      effectiveDate: string;
    },
  ) {
    if (!dto.reason?.trim()) {
      throw new BadRequestException('A transfer reason is required');
    }

    const emp = await this.prisma.employee.findUnique({ where: { id } });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');
    if (!this.rbac.canAccessEmployee(user, 'employees.transfer', emp)) {
      throw new ForbiddenException('Not authorized to transfer this employee');
    }

    const targetDepartmentId = dto.toDepartmentId ?? emp.departmentId ?? undefined;
    const targetTeamId = dto.toTeamId !== undefined ? (dto.toTeamId || undefined) : (emp.teamId ?? undefined);

    if (targetDepartmentId && !this.rbac.canAccessDepartment(user, 'employees.transfer', targetDepartmentId)) {
      throw new ForbiddenException('Not authorized to transfer employees into the destination department');
    }

    await this.validateOrgAssignments({
      departmentId: targetDepartmentId,
      teamId: targetTeamId,
    });

    const effectiveDate = new Date(dto.effectiveDate);
    if (Number.isNaN(effectiveDate.getTime())) {
      throw new BadRequestException('Invalid effective date');
    }

    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.employeeTransfer.create({
        data: {
          employeeId: id,
          fromDepartmentId: emp.departmentId,
          toDepartmentId: targetDepartmentId ?? null,
          fromTeamId: emp.teamId,
          toTeamId: targetTeamId ?? null,
          fromDesignation: emp.designation,
          toDesignation: dto.toDesignation ?? emp.designation,
          reason: dto.reason.trim(),
          effectiveDate,
          transferredById: user.id,
        },
      });

      if (targetDepartmentId && targetDepartmentId !== emp.departmentId) {
        if (emp.departmentId) {
          await tx.departmentMember.updateMany({
            where: { employeeId: id, departmentId: emp.departmentId, leftAt: null },
            data: { leftAt: effectiveDate, isPrimary: false },
          });
        }
        await tx.departmentMember.upsert({
          where: { departmentId_employeeId: { departmentId: targetDepartmentId, employeeId: id } },
          create: { departmentId: targetDepartmentId, employeeId: id, isPrimary: true, joinedAt: effectiveDate },
          update: { isPrimary: true, leftAt: null, joinedAt: effectiveDate },
        });
      }

      if (targetTeamId !== (emp.teamId ?? undefined)) {
        if (emp.teamId) {
          await tx.teamMember.updateMany({
            where: { employeeId: id, teamId: emp.teamId, leftAt: null },
            data: { leftAt: effectiveDate, isPrimary: false },
          });
        }
        if (targetTeamId) {
          await tx.teamMember.upsert({
            where: { teamId_employeeId: { teamId: targetTeamId, employeeId: id } },
            create: { teamId: targetTeamId, employeeId: id, isPrimary: true, joinedAt: effectiveDate },
            update: { isPrimary: true, leftAt: null, joinedAt: effectiveDate },
          });
        }
      }

      const updated = await tx.employee.update({
        where: { id },
        data: {
          departmentId: targetDepartmentId ?? null,
          teamId: targetTeamId ?? null,
          designation: dto.toDesignation ?? emp.designation,
        },
        include: {
          department: { select: { id: true, name: true, code: true } },
          team: { select: { id: true, name: true, code: true } },
        },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'EMPLOYEE_TRANSFERRED',
          module: 'employees',
          entityType: 'Employee',
          entityId: id,
          beforeData: { departmentId: emp.departmentId, teamId: emp.teamId, designation: emp.designation },
          afterData: { departmentId: updated.departmentId, teamId: updated.teamId, designation: updated.designation },
          reason: dto.reason.trim(),
        },
        tx,
      );

      const canViewSensitive = this.rbac.hasPermission(user, 'employees.sensitive');
      const canViewSalary = canViewSensitive || this.rbac.hasPermission(user, 'payroll.read');
      return { employee: this.sanitizeEmployee(updated, canViewSensitive, canViewSalary), transfer };
    });
  }

  async offboard(
    user: AuthenticatedUser,
    id: string,
    status: EmployeeStatus,
    reason?: string,
    exitDate?: string,
  ) {
    const emp = await this.prisma.employee.findUnique({ where: { id } });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');
    if (!this.rbac.canAccessEmployee(user, 'employees.delete', emp)) {
      throw new ForbiddenException('Not authorized to offboard this employee');
    }
    if (!([EmployeeStatus.RESIGNED, EmployeeStatus.TERMINATED, EmployeeStatus.SUSPENDED] as EmployeeStatus[]).includes(status)) {
      throw new BadRequestException('Invalid offboarding status');
    }

    // Protect last active Super Admin
    if (emp.userId) {
      const superAdminRole = await this.prisma.userRole.findFirst({
        where: { userId: emp.userId, role: { code: 'SUPER_ADMIN' } },
      });
      if (superAdminRole) {
        const activeSuperAdmins = await this.prisma.userRole.count({
          where: {
            role: { code: 'SUPER_ADMIN' },
            user: { isActive: true, deletedAt: null },
          },
        });
        if (activeSuperAdmins <= 1) {
          throw new ForbiddenException('Cannot offboard the last active Super Admin');
        }
      }
    }

    const effectiveExitDate = exitDate ? new Date(exitDate) : new Date();
    if (Number.isNaN(effectiveExitDate.getTime())) {
      throw new BadRequestException('Invalid offboarding date');
    }

    // Never permanently delete employees with historical records
    const updated = await this.prisma.$transaction(async (tx) => {
      const e = await tx.employee.update({
        where: { id },
        data: { status, exitDate: effectiveExitDate },
      });

      if (emp.userId) {
        await tx.user.update({ where: { id: emp.userId }, data: { isActive: false } });
        await tx.userSession.updateMany({
          where: { userId: emp.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      // Revoke all active device authorizations
      await tx.employeeDevice.updateMany({
        where: { employeeId: id, revokedAt: null },
        data: { isAuthorized: false, revokedAt: new Date() },
      });

      // End active memberships and reporting lines for terminal exit statuses
      if (status === EmployeeStatus.RESIGNED || status === EmployeeStatus.TERMINATED) {
        await tx.departmentMember.updateMany({
          where: { employeeId: id, leftAt: null },
          data: { leftAt: effectiveExitDate },
        });
        await tx.teamMember.updateMany({
          where: { employeeId: id, leftAt: null },
          data: { leftAt: effectiveExitDate },
        });
        await tx.reportingRelationship.updateMany({
          where: { OR: [{ employeeId: id }, { managerId: id }], endedAt: null },
          data: { endedAt: effectiveExitDate },
        });
      }

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'EMPLOYEE_OFFBOARDED',
          module: 'employees',
          entityType: 'Employee',
          entityId: id,
          beforeData: { status: emp.status },
          afterData: { status, exitDate: effectiveExitDate.toISOString() },
          reason,
        },
        tx,
      );
      return e;
    });

    return this.sanitizeEmployee(updated, false, false);
  }

  async registerDevice(
    user: AuthenticatedUser,
    employeeId: string,
    dto: { deviceName: string; deviceFingerprint: string; macAddress?: string; platform?: string },
  ) {
    const emp = await this.prisma.employee.findUnique({ where: { id: employeeId } });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');

    const isSelf = user.employeeId === employeeId;
    if (!isSelf && !this.rbac.hasPermission(user, 'devices.manage')) {
      throw new ForbiddenException('Not authorized to register devices for this employee');
    }

    const device = await this.prisma.employeeDevice.create({
      data: {
        employeeId,
        deviceName: dto.deviceName.trim(),
        deviceFingerprint: dto.deviceFingerprint.trim(),
        macAddress: dto.macAddress?.trim().toLowerCase() || null,
        platform: dto.platform?.trim() || null,
        isAuthorized: false,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'EMPLOYEE_DEVICE_REGISTERED',
      module: 'devices',
      entityType: 'EmployeeDevice',
      entityId: device.id,
      afterData: { employeeId, deviceName: device.deviceName, macAddress: device.macAddress },
    });

    return device;
  }

  async authorizeDevice(user: AuthenticatedUser, employeeId: string, deviceId: string, isAuthorized: boolean) {
    const device = await this.prisma.employeeDevice.findFirst({
      where: { id: deviceId, employeeId },
    });
    if (!device) throw new NotFoundException('Device not found for this employee');
    if (device.revokedAt) throw new BadRequestException('Cannot authorize a revoked device');

    const updated = await this.prisma.employeeDevice.update({
      where: { id: deviceId },
      data: {
        isAuthorized,
        authorizedById: isAuthorized ? user.id : null,
        authorizedAt: isAuthorized ? new Date() : null,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: isAuthorized ? 'EMPLOYEE_DEVICE_AUTHORIZED' : 'EMPLOYEE_DEVICE_DEAUTHORIZED',
      module: 'devices',
      entityType: 'EmployeeDevice',
      entityId: deviceId,
      afterData: { employeeId, isAuthorized },
    });

    return updated;
  }

  async revokeDevice(user: AuthenticatedUser, employeeId: string, deviceId: string) {
    const device = await this.prisma.employeeDevice.findFirst({
      where: { id: deviceId, employeeId },
    });
    if (!device) throw new NotFoundException('Device not found for this employee');

    const updated = await this.prisma.employeeDevice.update({
      where: { id: deviceId },
      data: { isAuthorized: false, revokedAt: new Date() },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'EMPLOYEE_DEVICE_REVOKED',
      module: 'devices',
      entityType: 'EmployeeDevice',
      entityId: deviceId,
      beforeData: { isAuthorized: device.isAuthorized },
      afterData: { isAuthorized: false, revokedAt: updated.revokedAt },
    });

    return updated;
  }

  private async validateOrgAssignments(params: {
    departmentId?: string;
    teamId?: string;
    officeId?: string;
    shiftScheduleId?: string;
    reportingManagerId?: string;
    selfEmployeeId?: string;
  }) {
    if (params.departmentId) {
      const dept = await this.prisma.department.findUnique({ where: { id: params.departmentId } });
      if (!dept || dept.deletedAt || !dept.isActive) {
        throw new BadRequestException('Selected department does not exist or is inactive');
      }
    }

    if (params.teamId) {
      const team = await this.prisma.team.findUnique({ where: { id: params.teamId } });
      if (!team || team.deletedAt || !team.isActive) {
        throw new BadRequestException('Selected team does not exist or is inactive');
      }
      if (params.departmentId && team.departmentId !== params.departmentId) {
        throw new BadRequestException('Selected team does not belong to the selected department');
      }
    }

    if (params.officeId) {
      const office = await this.prisma.office.findUnique({ where: { id: params.officeId } });
      if (!office || !office.isActive) {
        throw new BadRequestException('Selected office does not exist or is inactive');
      }
    }

    if (params.shiftScheduleId) {
      const shift = await this.prisma.shiftSchedule.findUnique({ where: { id: params.shiftScheduleId } });
      if (!shift) {
        throw new BadRequestException('Selected shift schedule does not exist');
      }
    }

    if (params.reportingManagerId) {
      if (params.selfEmployeeId && params.reportingManagerId === params.selfEmployeeId) {
        throw new BadRequestException('An employee cannot report to themselves');
      }
      const manager = await this.prisma.employee.findUnique({ where: { id: params.reportingManagerId } });
      if (!manager || manager.deletedAt) {
        throw new BadRequestException('Selected reporting manager does not exist');
      }
      // Circular reporting check when updating an existing employee
      if (params.selfEmployeeId) {
        const visited = new Set<string>([params.selfEmployeeId]);
        let currentManagerId: string | null = params.reportingManagerId;
        while (currentManagerId) {
          if (visited.has(currentManagerId)) {
            throw new BadRequestException('Reporting hierarchy cannot contain circular relationships');
          }
          visited.add(currentManagerId);
          const rel: { managerId: string } | null = await this.prisma.reportingRelationship.findFirst({
            where: { employeeId: currentManagerId, isPrimary: true, endedAt: null },
            select: { managerId: true },
          });
          currentManagerId = rel?.managerId ?? null;
        }
      }
    }
  }

  async createLoginAccount(
    user: AuthenticatedUser,
    id: string,
    initialPassword: string,
  ) {
    if (!initialPassword || initialPassword.length < 8) {
      throw new BadRequestException('Initial password must be at least 8 characters');
    }

    const emp = await this.prisma.employee.findUnique({ where: { id } });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');
    if (!this.rbac.canAccessEmployee(user, 'employees.edit', emp)) {
      throw new ForbiddenException('Not authorized to manage login account for this employee');
    }
    if (emp.userId) {
      throw new ConflictException('This employee already has a login account');
    }

    const email = emp.officialEmail.trim().toLowerCase();
    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new ConflictException(`A login account already exists for ${email}`);
    }

    const passwordHash = await bcrypt.hash(initialPassword, 12);

    const updated = await this.prisma.$transaction(async (tx) => {
      const loginUser = await tx.user.create({
        data: { email, passwordHash, isActive: true },
      });

      const empRole = await tx.role.findUnique({ where: { code: 'EMPLOYEE' } });
      if (empRole) {
        await tx.userRole.create({
          data: {
            userId: loginUser.id,
            roleId: empRole.id,
            scopeType: ScopeType.SELF,
            assignedById: user.id,
          },
        });
      }

      const updatedEmp = await tx.employee.update({
        where: { id },
        data: { userId: loginUser.id },
        select: { id: true, employeeCode: true, fullName: true, officialEmail: true, userId: true },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'EMPLOYEE_LOGIN_CREATED',
          module: 'employees',
          entityType: 'Employee',
          entityId: id,
          afterData: { userId: loginUser.id, email },
        },
        tx,
      );

      return updatedEmp;
    });

    return {
      ...updated,
      loginCreated: true,
    };
  }

  async deleteEmployee(user: AuthenticatedUser, id: string) {
    const emp = await this.prisma.employee.findUnique({ where: { id } });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');
    if (emp.userId && emp.userId === user.id) {
      throw new ForbiddenException('You cannot delete your own active employee account');
    }
    if (!this.rbac.canAccessEmployee(user, 'employees.delete', emp)) {
      throw new ForbiddenException('Not authorized to delete this employee');
    }

    const [attendanceCount, payrollCount] = await Promise.all([
      this.prisma.attendanceSession.count({ where: { employeeId: id } }),
      this.prisma.payrollEntry.count({ where: { employeeId: id } }),
    ]);

    const hasHistory = attendanceCount > 0 || payrollCount > 0;

    await this.prisma.$transaction(async (tx) => {
      // Soft-delete preserves historical payroll, attendance & audit integrity
      await tx.employee.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          exitDate: emp.exitDate ?? new Date(),
        },
      });

      if (emp.userId) {
        await tx.user.update({
          where: { id: emp.userId },
          data: { isActive: false, deletedAt: new Date() },
        });
        await tx.userSession.updateMany({
          where: { userId: emp.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'EMPLOYEE_DELETED',
          module: 'employees',
          entityType: 'Employee',
          entityId: id,
          beforeData: {
            employeeCode: emp.employeeCode,
            fullName: emp.fullName,
            officialEmail: emp.officialEmail,
            hasHistory,
          },
        },
        tx,
      );
    });

    return {
      deleted: true,
      id,
      employeeCode: emp.employeeCode,
      softDeleted: true,
      preservedHistory: hasHistory,
    };
  }

  private sanitizeEmployee<
    T extends {
      bankDetailsEncrypted?: string | null;
      taxInfoEncrypted?: string | null;
      monthlySalary?: unknown;
    },
  >(emp: T, includeSensitive: boolean, includeSalary = false) {
    const { bankDetailsEncrypted, taxInfoEncrypted, monthlySalary, ...rest } = emp;
    const base = {
      ...rest,
      ...(includeSalary && monthlySalary !== undefined
        ? { monthlySalary: monthlySalary !== null ? Number(monthlySalary) : null }
        : {}),
    };
    if (!includeSensitive) return base;
    return {
      ...base,
      bankDetails: bankDetailsEncrypted ? JSON.parse(this.crypto.decrypt(bankDetailsEncrypted)) : null,
      taxInfo: taxInfoEncrypted ? JSON.parse(this.crypto.decrypt(taxInfoEncrypted)) : null,
    };
  }
}

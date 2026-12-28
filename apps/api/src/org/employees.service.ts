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

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly rbac: RbacResolverService,
  ) {}

  async findAll(user: AuthenticatedUser, filters: { departmentId?: string; teamId?: string; status?: EmployeeStatus }) {
    const canViewSensitive = this.rbac.hasPermission(user, 'employees.sensitive');
    const employees = await this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
        ...(filters.teamId ? { teamId: filters.teamId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
      },
      orderBy: { employeeCode: 'asc' },
      include: {
        department: { select: { id: true, name: true, code: true } },
        team: { select: { id: true, name: true, code: true } },
        office: { select: { id: true, name: true, code: true } },
        shiftSchedule: { select: { id: true, name: true, officeStartTime: true, officeEndTime: true } },
      },
    });

    return employees
      .filter((e) => this.rbac.canAccessEmployee(user, 'employees.read', e))
      .map((e) => this.sanitizeEmployee(e, canViewSensitive));
  }

  async findOne(user: AuthenticatedUser, id: string) {
    const emp = await this.prisma.employee.findUnique({
      where: { id },
      include: {
        department: true,
        team: true,
        office: true,
        shiftSchedule: true,
        devices: { where: { revokedAt: null } },
        transferHistory: { orderBy: { effectiveDate: 'desc' } },
        managerRelations: {
          where: { endedAt: null },
          include: { manager: { select: { id: true, fullName: true, employeeCode: true, designation: true } } },
        },
      },
    });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');
    if (!this.rbac.canAccessEmployee(user, 'employees.read', emp)) {
      throw new ForbiddenException('Not authorized to view this employee');
    }
    const canViewSensitive = this.rbac.hasPermission(user, 'employees.sensitive');
    return this.sanitizeEmployee(emp, canViewSensitive);
  }

  async create(
    user: AuthenticatedUser,
    dto: {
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
    },
  ) {
    if (dto.departmentId && !this.rbac.canAccessDepartment(user, 'employees.create', dto.departmentId)) {
      throw new ForbiddenException('Not authorized to add employees to this department');
    }

    const email = dto.officialEmail.trim().toLowerCase();
    const exists = await this.prisma.employee.findUnique({ where: { officialEmail: email } });
    if (exists) throw new ConflictException('Employee with this official email already exists');

    const created = await this.prisma.$transaction(async (tx) => {
      const count = await tx.employee.count();
      const employeeCode = `GFE-${String(count + 1).padStart(4, '0')}`;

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
          mobileNumber: dto.mobileNumber,
          designation: dto.designation,
          employmentType: dto.employmentType ?? EmploymentType.FULL_TIME,
          status: EmployeeStatus.ACTIVE,
          joiningDate: new Date(dto.joiningDate),
          departmentId: dto.departmentId || null,
          teamId: dto.teamId || null,
          officeId: dto.officeId || null,
          shiftScheduleId: dto.shiftScheduleId || null,
          bankDetailsEncrypted: dto.bankDetails ? this.crypto.encrypt(JSON.stringify(dto.bankDetails)) : null,
          taxInfoEncrypted: dto.taxInfo ? this.crypto.encrypt(JSON.stringify(dto.taxInfo)) : null,
        },
      });

      if (dto.departmentId) {
        await tx.departmentMember.create({
          data: { departmentId: dto.departmentId, employeeId: employee.id, isPrimary: true },
        });
      }
      if (dto.teamId) {
        await tx.teamMember.create({
          data: { teamId: dto.teamId, employeeId: employee.id, isPrimary: true },
        });
      }
      if (dto.reportingManagerId) {
        await tx.reportingRelationship.create({
          data: { employeeId: employee.id, managerId: dto.reportingManagerId, isPrimary: true },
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
          afterData: { employeeCode, fullName: employee.fullName, officialEmail: email },
        },
        tx,
      );

      return employee;
    });

    return this.sanitizeEmployee(created, false);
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
    const emp = await this.prisma.employee.findUnique({ where: { id } });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');

    const result = await this.prisma.$transaction(async (tx) => {
      const transfer = await tx.employeeTransfer.create({
        data: {
          employeeId: id,
          fromDepartmentId: emp.departmentId,
          toDepartmentId: dto.toDepartmentId ?? emp.departmentId,
          fromTeamId: emp.teamId,
          toTeamId: dto.toTeamId ?? emp.teamId,
          fromDesignation: emp.designation,
          toDesignation: dto.toDesignation ?? emp.designation,
          reason: dto.reason,
          effectiveDate: new Date(dto.effectiveDate),
          transferredById: user.id,
        },
      });

      const updated = await tx.employee.update({
        where: { id },
        data: {
          departmentId: dto.toDepartmentId ?? emp.departmentId,
          teamId: dto.toTeamId ?? emp.teamId,
          designation: dto.toDesignation ?? emp.designation,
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
          reason: dto.reason,
        },
        tx,
      );

      return { employee: this.sanitizeEmployee(updated, false), transfer };
    });

    return result;
  }

  async offboard(user: AuthenticatedUser, id: string, status: EmployeeStatus, reason?: string) {
    const emp = await this.prisma.employee.findUnique({ where: { id } });
    if (!emp || emp.deletedAt) throw new NotFoundException('Employee not found');
    if (!this.rbac.canAccessEmployee(user, 'employees.delete', emp)) {
      throw new ForbiddenException('Not authorized to offboard this employee');
    }
    if (!([EmployeeStatus.RESIGNED, EmployeeStatus.TERMINATED, EmployeeStatus.SUSPENDED] as EmployeeStatus[]).includes(status)) {
      throw new BadRequestException('Invalid offboarding status');
    }

    // Never permanently delete employees with historical records
    const updated = await this.prisma.$transaction(async (tx) => {
      const e = await tx.employee.update({
        where: { id },
        data: { status, exitDate: new Date() },
      });
      if (emp.userId) {
        await tx.user.update({ where: { id: emp.userId }, data: { isActive: false } });
        await tx.userSession.updateMany({ where: { userId: emp.userId, revokedAt: null }, data: { revokedAt: new Date() } });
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
          afterData: { status },
          reason,
        },
        tx,
      );
      return e;
    });

    return this.sanitizeEmployee(updated, false);
  }

  private sanitizeEmployee<T extends { bankDetailsEncrypted?: string | null; taxInfoEncrypted?: string | null }>(
    emp: T,
    includeSensitive: boolean,
  ) {
    const { bankDetailsEncrypted, taxInfoEncrypted, ...rest } = emp;
    if (!includeSensitive) return rest;
    return {
      ...rest,
      bankDetails: bankDetailsEncrypted ? JSON.parse(this.crypto.decrypt(bankDetailsEncrypted)) : null,
      taxInfo: taxInfoEncrypted ? JSON.parse(this.crypto.decrypt(taxInfoEncrypted)) : null,
    };
  }
}

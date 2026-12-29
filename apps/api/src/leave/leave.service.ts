import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus } from '@prisma/client';
import Decimal from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RbacResolverService } from '../rbac/rbac-resolver.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';
import { toWorkDate } from '../attendance/attendance.service';

@Injectable()
export class LeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacResolverService,
  ) {}

  listTypes(includeInactive = false) {
    return this.prisma.leaveType.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async createType(
    user: AuthenticatedUser,
    dto: {
      code: string;
      name: string;
      isPaid?: boolean;
      annualEntitlement?: number;
      accrualPerMonth?: number;
      maxCarryForward?: number;
      encashable?: boolean;
      requiresDocument?: boolean;
    },
  ) {
    const code = dto.code.trim().toUpperCase();
    const exists = await this.prisma.leaveType.findUnique({ where: { code } });
    if (exists) throw new ConflictException('Leave type code already exists');

    const created = await this.prisma.leaveType.create({
      data: {
        code,
        name: dto.name.trim(),
        isPaid: dto.isPaid ?? true,
        annualEntitlement: dto.annualEntitlement ?? 12,
        accrualPerMonth: dto.accrualPerMonth ?? 1,
        maxCarryForward: dto.maxCarryForward ?? 0,
        encashable: dto.encashable ?? false,
        requiresDocument: dto.requiresDocument ?? false,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'LEAVE_TYPE_CREATED',
      module: 'leave',
      entityType: 'LeaveType',
      entityId: created.id,
      afterData: created,
    });
    return created;
  }

  async updateType(
    user: AuthenticatedUser,
    id: string,
    dto: {
      name?: string;
      isPaid?: boolean;
      annualEntitlement?: number;
      accrualPerMonth?: number;
      maxCarryForward?: number;
      encashable?: boolean;
      requiresDocument?: boolean;
      isActive?: boolean;
    },
  ) {
    const existing = await this.prisma.leaveType.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Leave type not found');

    const updated = await this.prisma.leaveType.update({ where: { id }, data: dto });
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'LEAVE_TYPE_UPDATED',
      module: 'leave',
      entityType: 'LeaveType',
      entityId: id,
      beforeData: existing,
      afterData: updated,
    });
    return updated;
  }

  listHolidays(year?: number) {
    return this.prisma.holidayCalendar.findMany({
      where: year ? { year } : {},
      orderBy: { date: 'asc' },
      include: {
        office: { select: { id: true, name: true, code: true } },
        department: { select: { id: true, name: true, code: true } },
      },
    });
  }

  async createHoliday(
    user: AuthenticatedUser,
    dto: {
      name: string;
      date: string;
      officeId?: string;
      departmentId?: string;
      isPaid?: boolean;
      isOptional?: boolean;
    },
  ) {
    const date = toWorkDate(new Date(dto.date));
    const year = date.getUTCFullYear();
    const created = await this.prisma.holidayCalendar.create({
      data: {
        name: dto.name.trim(),
        date,
        year,
        officeId: dto.officeId || null,
        departmentId: dto.departmentId || null,
        isPaid: dto.isPaid ?? true,
        isOptional: dto.isOptional ?? false,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'HOLIDAY_CREATED',
      module: 'leave',
      entityType: 'HolidayCalendar',
      entityId: created.id,
      afterData: created,
    });
    return created;
  }

  async deleteHoliday(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.holidayCalendar.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Holiday not found');
    await this.prisma.holidayCalendar.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'HOLIDAY_DELETED',
      module: 'leave',
      entityType: 'HolidayCalendar',
      entityId: id,
      beforeData: existing,
    });
    return { deleted: true, id };
  }

  async getBalances(user: AuthenticatedUser, employeeId?: string, year?: number) {
    const targetEmployeeId = employeeId || user.employeeId;
    if (!targetEmployeeId) throw new BadRequestException('Employee ID is required');
    const targetYear = year || new Date().getUTCFullYear();

    if (targetEmployeeId !== user.employeeId && !this.rbac.hasPermission(user, 'leave.approve')) {
      throw new ForbiddenException('Not authorized to view other employees leave balances');
    }

    return this.prisma.leaveBalance.findMany({
      where: { employeeId: targetEmployeeId, year: targetYear },
      include: { leaveType: true },
      orderBy: { leaveType: { name: 'asc' } },
    });
  }

  async apply(
    user: AuthenticatedUser,
    dto: {
      leaveTypeId: string;
      startDate: string;
      endDate: string;
      reason: string;
      isHalfDay?: boolean;
      attachmentKey?: string;
    },
  ) {
    if (!user.employeeId) throw new BadRequestException('Employee profile required');
    const start = toWorkDate(new Date(dto.startDate));
    const end = toWorkDate(new Date(dto.endDate));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Invalid start or end date');
    }
    if (end < start) throw new BadRequestException('End date cannot be before start date');

    const leaveType = await this.prisma.leaveType.findUnique({ where: { id: dto.leaveTypeId } });
    if (!leaveType || !leaveType.isActive) {
      throw new BadRequestException('Selected leave type is invalid or inactive');
    }

    const totalDays = dto.isHalfDay && start.getTime() === end.getTime()
      ? new Decimal(0.5)
      : new Decimal(Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1);
    const year = start.getUTCFullYear();

    return this.prisma.$transaction(async (tx) => {
      // Prevent overlapping leave applications
      const overlap = await tx.leaveApplication.findFirst({
        where: {
          employeeId: user.employeeId!,
          status: { in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED] },
          startDate: { lte: end },
          endDate: { gte: start },
        },
      });
      if (overlap) {
        throw new ConflictException('Overlapping leave application already exists for these dates');
      }

      // Check & reserve balance for paid leave types
      if (leaveType.isPaid) {
        const balance = await tx.leaveBalance.upsert({
          where: {
            employeeId_leaveTypeId_year: {
              employeeId: user.employeeId!,
              leaveTypeId: leaveType.id,
              year,
            },
          },
          create: {
            employeeId: user.employeeId!,
            leaveTypeId: leaveType.id,
            year,
            allocated: leaveType.annualEntitlement,
            used: 0,
            pending: 0,
          },
          update: {},
        });

        const available = new Decimal(balance.allocated)
          .plus(balance.carriedOver)
          .minus(balance.used)
          .minus(balance.pending);

        if (available.lt(totalDays)) {
          throw new BadRequestException(
            `Insufficient ${leaveType.name} balance. Available: ${available.toString()} day(s), requested: ${totalDays.toString()}.`,
          );
        }

        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: { pending: new Decimal(balance.pending).plus(totalDays).toFixed(2) },
        });
      }

      const app = await tx.leaveApplication.create({
        data: {
          employeeId: user.employeeId!,
          leaveTypeId: dto.leaveTypeId,
          startDate: start,
          endDate: end,
          totalDays: totalDays.toFixed(2),
          reason: dto.reason.trim(),
          attachmentKey: dto.attachmentKey || null,
          status: ApprovalStatus.PENDING,
        },
        include: { leaveType: true },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'LEAVE_APPLIED',
          module: 'leave',
          entityType: 'LeaveApplication',
          entityId: app.id,
          afterData: { startDate: dto.startDate, endDate: dto.endDate, totalDays: totalDays.toString() },
        },
        tx,
      );

      return app;
    });
  }

  async findAll(user: AuthenticatedUser) {
    const apps = await this.prisma.leaveApplication.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        leaveType: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            departmentId: true,
            teamId: true,
            department: { select: { name: true } },
          },
        },
      },
    });
    return apps.filter((a) => this.rbac.canAccessEmployee(user, 'leave.read', a.employee));
  }

  async decide(
    user: AuthenticatedUser,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    comment?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const app = await tx.leaveApplication.findUnique({
        where: { id },
        include: { leaveType: true, employee: true },
      });
      if (!app) throw new NotFoundException('Leave application not found');
      if (app.employeeId === user.employeeId && !user.isSuperAdmin) {
        throw new ForbiddenException('Cannot approve your own leave request');
      }
      if (!this.rbac.canAccessEmployee(user, 'leave.approve', app.employee)) {
        throw new ForbiddenException('Not authorized to decide leave for this employee');
      }
      if (app.status !== ApprovalStatus.PENDING) {
        throw new BadRequestException(`Leave request is already ${app.status}`);
      }

      const year = app.startDate.getUTCFullYear();
      const days = new Decimal(app.totalDays);

      if (app.leaveType.isPaid) {
        const balance = await tx.leaveBalance.findUnique({
          where: {
            employeeId_leaveTypeId_year: {
              employeeId: app.employeeId,
              leaveTypeId: app.leaveTypeId,
              year,
            },
          },
        });
        if (balance) {
          const nextPending = Decimal.max(0, new Decimal(balance.pending).minus(days));
          const nextUsed =
            decision === 'APPROVED' ? new Decimal(balance.used).plus(days) : new Decimal(balance.used);
          await tx.leaveBalance.update({
            where: { id: balance.id },
            data: {
              pending: nextPending.toFixed(2),
              used: nextUsed.toFixed(2),
            },
          });
        }
      }

      const updated = await tx.leaveApplication.update({
        where: { id },
        data: { status: decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED },
      });

      await tx.leaveApproval.create({
        data: {
          applicationId: id,
          stepOrder: 0,
          approverId: user.id,
          status: decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
          comment: comment || null,
          decidedAt: new Date(),
        },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: decision === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
          module: 'leave',
          entityType: 'LeaveApplication',
          entityId: id,
          afterData: { decision, totalDays: days.toString(), comment },
          reason: comment,
        },
        tx,
      );

      return updated;
    });
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus } from '@prisma/client';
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

  listTypes() {
    return this.prisma.leaveType.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }

  async apply(
    user: AuthenticatedUser,
    dto: { leaveTypeId: string; startDate: string; endDate: string; reason: string },
  ) {
    if (!user.employeeId) throw new BadRequestException('Employee profile required');
    const start = toWorkDate(new Date(dto.startDate));
    const end = toWorkDate(new Date(dto.endDate));
    if (end < start) throw new BadRequestException('End date cannot be before start date');

    // Prevent overlapping leave applications
    const overlap = await this.prisma.leaveApplication.findFirst({
      where: {
        employeeId: user.employeeId,
        status: { in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED] },
        startDate: { lte: end },
        endDate: { gte: start },
      },
    });
    if (overlap) {
      throw new ConflictException('Overlapping leave application already exists for these dates');
    }

    const totalDays = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
    const app = await this.prisma.leaveApplication.create({
      data: {
        employeeId: user.employeeId,
        leaveTypeId: dto.leaveTypeId,
        startDate: start,
        endDate: end,
        totalDays: totalDays.toFixed(2),
        reason: dto.reason,
        status: ApprovalStatus.PENDING,
      },
      include: { leaveType: true },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'LEAVE_APPLIED',
      module: 'leave',
      entityType: 'LeaveApplication',
      entityId: app.id,
      afterData: { startDate: dto.startDate, endDate: dto.endDate, totalDays },
    });

    return app;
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
    const app = await this.prisma.leaveApplication.findUnique({
      where: { id },
      include: { leaveType: true },
    });
    if (!app) throw new NotFoundException('Leave application not found');
    if (app.employeeId === user.employeeId && !user.isSuperAdmin) {
      throw new ForbiddenException('Cannot approve your own leave request');
    }
    if (app.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`Leave request is already ${app.status}`);
    }

    const updated = await this.prisma.leaveApplication.update({
      where: { id },
      data: { status: decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: decision === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
      module: 'leave',
      entityType: 'LeaveApplication',
      entityId: id,
      afterData: { decision, comment },
    });

    return updated;
  }
}

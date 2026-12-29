import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus, WfhDurationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RbacResolverService } from '../rbac/rbac-resolver.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';
import { toWorkDate } from '../attendance/attendance.service';

@Injectable()
export class WfhService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacResolverService,
    private readonly notifications: NotificationsService,
  ) {}

  async apply(
    user: AuthenticatedUser,
    dto: { wfhDate: string; durationType?: WfhDurationType; reason: string; attachmentKey?: string },
  ) {
    if (!user.employeeId) throw new BadRequestException('Employee profile required');
    const wfhDate = toWorkDate(new Date(dto.wfhDate));

    const existing = await this.prisma.wFHApplication.findUnique({
      where: { employeeId_wfhDate: { employeeId: user.employeeId, wfhDate } },
    });
    if (existing && existing.status !== ApprovalStatus.CANCELLED) {
      throw new ConflictException('A WFH application already exists for this date');
    }

    const defaultPolicy = await this.prisma.attendancePolicyVersion.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });
    const chain = defaultPolicy?.wfhApprovalChain ?? ['DEPARTMENT_HEAD', 'HR'];

    const app = await this.prisma.$transaction(async (tx) => {
      const created = await tx.wFHApplication.create({
        data: {
          employeeId: user.employeeId!,
          wfhDate,
          durationType: dto.durationType ?? WfhDurationType.FULL_DAY,
          reason: dto.reason,
          attachmentKey: dto.attachmentKey ?? null,
          status: ApprovalStatus.PENDING,
          currentStep: 0,
          approvals: {
            create: chain.map((stepRole, idx) => ({
              stepOrder: idx,
              stepRole,
              status: ApprovalStatus.PENDING,
            })),
          },
        },
        include: { approvals: { orderBy: { stepOrder: 'asc' } } },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'WFH_APPLIED',
          module: 'wfh',
          entityType: 'WFHApplication',
          entityId: created.id,
          afterData: { wfhDate: wfhDate.toISOString(), durationType: created.durationType },
        },
        tx,
      );

      return created;
    });

    await this.notifications.notifyAdminsAndHr({
      title: 'New WFH Application',
      message: `${user.email} applied for WFH on ${wfhDate.toISOString().slice(0, 10)}.`,
      type: 'APPROVAL',
      link: '/wfh',
    });

    return app;
  }

  /**
   * Grant occasional / Saturday WFH to all active employees at once (HR or Super Admin).
   */
  async allowBulkWfh(
    user: AuthenticatedUser,
    dto: { wfhDate: string; reason: string; durationType?: WfhDurationType },
  ) {
    const wfhDate = toWorkDate(new Date(dto.wfhDate));
    const dateLabel = wfhDate.toISOString().slice(0, 10);
    const activeEmployees = await this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        status: { in: ['ACTIVE', 'PROBATION'] },
      },
      select: { id: true, userId: true },
    });

    let grantedCount = 0;
    for (const emp of activeEmployees) {
      await this.prisma.wFHApplication.upsert({
        where: { employeeId_wfhDate: { employeeId: emp.id, wfhDate } },
        update: {
          status: ApprovalStatus.APPROVED,
          durationType: dto.durationType ?? WfhDurationType.FULL_DAY,
          reason: dto.reason,
        },
        create: {
          employeeId: emp.id,
          wfhDate,
          durationType: dto.durationType ?? WfhDurationType.FULL_DAY,
          reason: dto.reason,
          status: ApprovalStatus.APPROVED,
          currentStep: 1,
        },
      });
      grantedCount++;

      if (emp.userId) {
        await this.notifications.create({
          userId: emp.userId,
          title: 'Company WFH Approved',
          message: `Occasional WFH has been allowed for all employees on ${dateLabel}. Reason: ${dto.reason}`,
          type: 'INFO',
          link: '/wfh',
        });
      }
    }

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'BULK_WFH_ALLOWED',
      module: 'wfh',
      entityType: 'WFHApplication',
      afterData: { wfhDate: dateLabel, grantedCount, reason: dto.reason },
      reason: dto.reason,
    });

    return { wfhDate: dateLabel, grantedCount, status: 'APPROVED' };
  }

  async findAll(user: AuthenticatedUser, status?: ApprovalStatus) {
    const apps = await this.prisma.wFHApplication.findMany({
      where: status ? { status } : {},
      orderBy: { wfhDate: 'desc' },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            departmentId: true,
            teamId: true,
            department: { select: { name: true } },
            team: { select: { name: true } },
          },
        },
        approvals: { orderBy: { stepOrder: 'asc' } },
      },
    });
    return apps.filter((a) => this.rbac.canAccessEmployee(user, 'wfh.read', a.employee));
  }

  async decide(
    user: AuthenticatedUser,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    comment?: string,
  ) {
    const app = await this.prisma.wFHApplication.findUnique({
      where: { id },
      include: { employee: true, approvals: { orderBy: { stepOrder: 'asc' } } },
    });
    if (!app) throw new NotFoundException('WFH application not found');
    if (app.employeeId === user.employeeId && !user.isSuperAdmin) {
      throw new ForbiddenException('You cannot approve or reject your own WFH application');
    }
    if (app.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`WFH application is already ${app.status}`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const pendingStep = app.approvals.find((s) => s.status === ApprovalStatus.PENDING);
      if (pendingStep) {
        await tx.wFHApproval.update({
          where: { id: pendingStep.id },
          data: {
            status: decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
            approverId: user.id,
            comment,
            decidedAt: new Date(),
          },
        });
      }

      const isFinalApproval =
        decision === 'APPROVED' &&
        (app.currentStep + 1 >= app.approvals.length || user.isSuperAdmin);

      const newStatus =
        decision === 'REJECTED'
          ? ApprovalStatus.REJECTED
          : isFinalApproval
            ? ApprovalStatus.APPROVED
            : ApprovalStatus.PENDING;

      const res = await tx.wFHApplication.update({
        where: { id },
        data: {
          status: newStatus,
          currentStep: decision === 'APPROVED' ? app.currentStep + 1 : app.currentStep,
        },
        include: { approvals: { orderBy: { stepOrder: 'asc' } } },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: decision === 'APPROVED' ? 'WFH_APPROVED' : 'WFH_REJECTED',
          module: 'wfh',
          entityType: 'WFHApplication',
          entityId: id,
          afterData: { status: newStatus, comment },
        },
        tx,
      );

      return res;
    });

    if (app.employee.userId) {
      await this.notifications.create({
        userId: app.employee.userId,
        title: `WFH Request ${updated.status}`,
        message: `Your WFH request for ${app.wfhDate.toISOString().slice(0, 10)} was ${updated.status.toLowerCase()}${comment ? `: ${comment}` : '.'}`,
        type: updated.status === ApprovalStatus.APPROVED ? 'INFO' : 'WARNING',
        link: '/wfh',
      });
    }

    return updated;
  }

  async cancel(user: AuthenticatedUser, id: string) {
    const app = await this.prisma.wFHApplication.findUnique({ where: { id } });
    if (!app) throw new NotFoundException('WFH application not found');
    if (app.employeeId !== user.employeeId && !user.isSuperAdmin) {
      throw new ForbiddenException('Not authorized to cancel this application');
    }
    if (app.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException('Only pending WFH applications can be cancelled');
    }
    return this.prisma.wFHApplication.update({
      where: { id },
      data: { status: ApprovalStatus.CANCELLED },
    });
  }
}

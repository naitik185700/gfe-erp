import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AttendanceState, BreakSource, BreakType, ScopeType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';
import { toWorkDate } from '../attendance/attendance.service';

@Injectable()
export class BreaksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async startBreak(
    user: AuthenticatedUser,
    dto: { type: BreakType; reason?: string; isEmergencyOverride?: boolean },
  ) {
    if (!user.employeeId) throw new BadRequestException('Employee profile required');

    const workDate = toWorkDate(new Date());
    const now = new Date();

    // Serializable transaction prevents concurrent break-slot bypass across devices
    return this.prisma.$transaction(
      async (tx) => {
        const session = await tx.attendanceSession.findUnique({
          where: { employeeId_workDate: { employeeId: user.employeeId!, workDate } },
          include: {
            employee: true,
            policyVersion: true,
            breaks: { orderBy: { startedAt: 'asc' } },
          },
        });

        if (!session || !session.checkInAt) {
          throw new BadRequestException('You must check in before starting a break');
        }
        if (session.state === AttendanceState.CHECKED_OUT) {
          throw new BadRequestException('Cannot start a break after check-out');
        }

        // Prevent duplicate / overlapping breaks
        const alreadyOnBreak = session.breaks.some((b) => b.isActive);
        if (alreadyOnBreak) {
          throw new ConflictException('You already have an active break in progress');
        }

        const policy = session.policyVersion;

        // First-break eligibility rule (default: 90 minutes after check-in)
        if (!dto.isEmergencyOverride && dto.type !== BreakType.EMERGENCY) {
          const minsSinceCheckIn = Math.floor((now.getTime() - session.checkInAt.getTime()) / 60_000);
          if (minsSinceCheckIn < policy.firstBreakEligibilityMins) {
            throw new BadRequestException(
              `Breaks are not permitted during the first ${policy.firstBreakEligibilityMins} minutes after check-in (${minsSinceCheckIn}m elapsed).`,
            );
          }

          // Minimum gap between short breaks (default: 60 minutes)
          const completedShortBreaks = session.breaks.filter(
            (b) => b.type === BreakType.SHORT_BREAK_1 || b.type === BreakType.SHORT_BREAK_2,
          );
          if (dto.type === BreakType.SHORT_BREAK_1 || dto.type === BreakType.SHORT_BREAK_2) {
            if (completedShortBreaks.length >= policy.shortBreakCount) {
              throw new BadRequestException(`Short break quota (${policy.shortBreakCount}) exhausted for today.`);
            }
            const lastShort = completedShortBreaks[completedShortBreaks.length - 1];
            if (lastShort?.endedAt) {
              const gapMins = Math.floor((now.getTime() - lastShort.endedAt.getTime()) / 60_000);
              if (gapMins < policy.minGapBetweenBreaksMins) {
                throw new BadRequestException(
                  `Must wait at least ${policy.minGapBetweenBreaksMins} minutes between short breaks (${gapMins}m elapsed).`,
                );
              }
            }
          }

          if (dto.type === BreakType.LUNCH) {
            const lunchTaken = session.breaks.some((b) => b.type === BreakType.LUNCH);
            if (lunchTaken) {
              throw new BadRequestException('Lunch break has already been taken today');
            }
          }

          // Global/Office/Dept/Team concurrency limit check
          const scopeWhere =
            policy.breakConcurrencyScope === ScopeType.TEAM && session.employee.teamId
              ? { employee: { teamId: session.employee.teamId } }
              : policy.breakConcurrencyScope === ScopeType.DEPARTMENT && session.employee.departmentId
                ? { employee: { departmentId: session.employee.departmentId } }
                : session.employee.officeId
                  ? { employee: { officeId: session.employee.officeId } }
                  : {};

          const activeCount = await tx.attendanceBreak.count({
            where: { isActive: true, ...scopeWhere },
          });

          if (activeCount >= policy.maxSimultaneousBreaks) {
            throw new ConflictException(
              `Maximum simultaneous break limit (${policy.maxSimultaneousBreaks}) reached. Please wait until a slot is released or request an emergency exception.`,
            );
          }
        }

        const brk = await tx.attendanceBreak.create({
          data: {
            sessionId: session.id,
            employeeId: user.employeeId!,
            type: dto.type,
            source: dto.isEmergencyOverride ? BreakSource.EMERGENCY_APPROVED : BreakSource.EMPLOYEE_MANUAL,
            startedAt: now,
            reason: dto.reason,
            isActive: true,
          },
        });

        const nextState = dto.type === BreakType.LUNCH ? AttendanceState.ON_LUNCH : AttendanceState.ON_BREAK;
        await tx.attendanceSession.update({
          where: { id: session.id },
          data: { state: nextState },
        });

        await tx.attendanceEvent.create({
          data: {
            sessionId: session.id,
            fromState: session.state,
            toState: nextState,
            eventType: dto.type === BreakType.LUNCH ? 'LUNCH_STARTED' : 'BREAK_STARTED',
            source: 'WEB',
            actorId: user.id,
          },
        });

        await this.audit.log(
          {
            actorId: user.id,
            actorEmail: user.email,
            action: 'BREAK_STARTED',
            module: 'breaks',
            entityType: 'AttendanceBreak',
            entityId: brk.id,
            afterData: { type: dto.type, startedAt: now.toISOString() },
          },
          tx,
        );

        return brk;
      },
      { isolationLevel: 'Serializable' },
    );
  }

  async endBreak(user: AuthenticatedUser) {
    if (!user.employeeId) throw new BadRequestException('Employee profile required');

    const active = await this.prisma.attendanceBreak.findFirst({
      where: { employeeId: user.employeeId, isActive: true },
      include: { session: true },
    });
    if (!active) throw new NotFoundException('No active break found');

    const now = new Date();
    const durationMins = Math.max(0, Math.round((now.getTime() - active.startedAt.getTime()) / 60_000));
    const returnState = active.session.wfhApplicationId ? AttendanceState.WFH : AttendanceState.WORKING;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceBreak.update({
        where: { id: active.id },
        data: { endedAt: now, durationMins, isActive: false },
      });

      await tx.attendanceSession.update({
        where: { id: active.sessionId },
        data: { state: returnState },
      });

      await tx.attendanceEvent.create({
        data: {
          sessionId: active.sessionId,
          fromState: active.session.state,
          toState: returnState,
          eventType: active.type === BreakType.LUNCH ? 'LUNCH_ENDED' : 'BREAK_ENDED',
          source: 'WEB',
          actorId: user.id,
          metadata: { durationMins },
        },
      });

      return updated;
    });
  }

  async getActiveBreaks() {
    const items = await this.prisma.attendanceBreak.findMany({
      where: { isActive: true },
      orderBy: { startedAt: 'asc' },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            department: { select: { name: true } },
            team: { select: { name: true } },
          },
        },
      },
    });
    const policy = await this.prisma.attendancePolicyVersion.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });
    return {
      activeCount: items.length,
      maxSimultaneousBreaks: policy?.maxSimultaneousBreaks ?? 2,
      availableSlots: Math.max(0, (policy?.maxSimultaneousBreaks ?? 2) - items.length),
      items,
    };
  }
}

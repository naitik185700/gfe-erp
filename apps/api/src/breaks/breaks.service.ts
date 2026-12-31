import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AttendanceState, BreakSource, BreakType, ScopeType } from '@prisma/client';
import { DEFAULT_EXEMPT_EMAILS } from '@gfe/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RbacResolverService } from '../rbac/rbac-resolver.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AuthenticatedUser } from '../rbac/permissions.decorator';
import { distanceMeters, isUserExemptFromRestrictions, toWorkDate } from '../attendance/attendance.service';

@Injectable()
export class BreaksService implements OnModuleInit, OnModuleDestroy {
  private autoLunchTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacResolverService,
    private readonly realtime: RealtimeGateway,
  ) {}

  onModuleInit() {
    // Check every 30s:
    // 1) Auto-start Lunch Break at 1:00 PM IST for non-exempt checked-in employees
    // 2) Auto-resume WORKING for exempt accounts once a break reaches its limit (no deficit/alert)
    this.autoLunchTimer = setInterval(() => {
      void this.autoStartLunchBreaks().catch(() => {});
      void this.autoResumeExemptBreaks().catch(() => {});
    }, 30_000);
  }

  async autoResumeExemptBreaks() {
    const now = new Date();
    const envExemptEmails = (process.env.EXEMPT_USER_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const exemptEmails = new Set<string>([...DEFAULT_EXEMPT_EMAILS, ...envExemptEmails]);

    const activeBreaks = await this.prisma.attendanceBreak.findMany({
      where: { isActive: true },
      include: {
        session: true,
        employee: { select: { officialEmail: true } },
      },
    });

    const limitMap: Record<string, number> = {
      SHORT_BREAK_1: 15,
      SHORT_BREAK_2: 15,
      LUNCH: 45,
      MISCELLANEOUS: 7,
      AUTO_DISCONNECT: 7,
    };

    for (const brk of activeBreaks) {
      const email = brk.employee.officialEmail.trim().toLowerCase();
      if (!exemptEmails.has(email)) continue;

      const limit = limitMap[brk.type];
      if (!limit) continue;

      const elapsedMins = Math.floor((now.getTime() - brk.startedAt.getTime()) / 60_000);
      if (elapsedMins < limit) continue;

      const returnState = brk.session.wfhApplicationId ? AttendanceState.WFH : AttendanceState.WORKING;
      await this.prisma.$transaction(async (tx) => {
        await tx.attendanceBreak.update({
          where: { id: brk.id },
          data: { endedAt: now, durationMins: limit, isActive: false },
        });
        await tx.attendanceSession.update({
          where: { id: brk.sessionId },
          data: { state: returnState },
        });
      });
    }
  }

  onModuleDestroy() {
    if (this.autoLunchTimer) clearInterval(this.autoLunchTimer);
  }

  /**
   * Automatically starts Lunch Break (45m) between 1:00 PM and 1:45 PM IST for all checked-in
   * non-exempt, non-WFH employees who are WORKING and haven't taken lunch today.
   * Employees must end their own lunch break inside the office GPS radius; exceeding 45m starts deduction.
   */
  async autoStartLunchBreaks() {
    const now = new Date();
    const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const istMins = istNow.getHours() * 60 + istNow.getMinutes();
    const lunchStartMins = 13 * 60; // 1:00 PM IST
    const lunchEndMins = 13 * 60 + 45; // 1:45 PM IST

    if (istMins < lunchStartMins || istMins >= lunchEndMins) return;

    const workDate = toWorkDate(now);
    const isSaturday = istNow.getDay() === 6;
    const envExemptEmails = (process.env.EXEMPT_USER_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const exemptEmails = Array.from(new Set<string>([...DEFAULT_EXEMPT_EMAILS, ...envExemptEmails]));
    const superAdminEmail = (process.env.SEED_SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
    const monFriOnlyEmails = ['hr@guardianfinancialexperts.com'];

    const sessions = await this.prisma.attendanceSession.findMany({
      where: {
        workDate,
        state: AttendanceState.WORKING,
        wfhApplicationId: null,
        checkInAt: { not: null },
      },
      include: {
        employee: { select: { id: true, fullName: true, officialEmail: true, userId: true } },
        breaks: { select: { id: true, type: true, isActive: true } },
      },
    });

    for (const s of sessions) {
      const email = s.employee.officialEmail.trim().toLowerCase();
      if (email === superAdminEmail || exemptEmails.includes(email)) continue;
      // hr@guardianfinancialexperts.com works Monday–Friday only (Saturday is off)
      if (isSaturday && monFriOnlyEmails.includes(email)) continue;

      const hasLunchToday = s.breaks.some((b) => b.type === BreakType.LUNCH);
      const hasActiveBreak = s.breaks.some((b) => b.isActive);
      if (hasLunchToday || hasActiveBreak) continue;

      try {
        const brk = await this.prisma.$transaction(async (tx) => {
          const created = await tx.attendanceBreak.create({
            data: {
              sessionId: s.id,
              employeeId: s.employeeId,
              type: BreakType.LUNCH,
              source: BreakSource.ADMIN_OVERRIDE,
              startedAt: now,
              reason: 'Auto-started at 1:00 PM IST Lunch Time',
              isActive: true,
            },
          });
          await tx.attendanceSession.update({
            where: { id: s.id },
            data: { state: AttendanceState.ON_LUNCH },
          });
          await tx.attendanceEvent.create({
            data: {
              sessionId: s.id,
              fromState: s.state,
              toState: AttendanceState.ON_LUNCH,
              eventType: 'LUNCH_AUTO_STARTED',
              source: 'SYSTEM',
              metadata: { autoStartedAt: now.toISOString(), limitMins: 45 },
            },
          });
          return created;
        });

        this.realtime.broadcast('attendance:lunch-auto-started', {
          employeeId: s.employeeId,
          fullName: s.employee.fullName,
          breakId: brk.id,
          startedAt: now.toISOString(),
        });
      } catch {
        // Ignore race condition if employee manually started break concurrently
      }
    }
  }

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
            employee: { include: { department: { select: { code: true } } } },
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

        // Security: only Super Admin or users with breaks.approve may use emergency break overrides
        const canEmergencyOverride =
          user.isSuperAdmin || this.rbac.hasPermission(user, 'breaks.approve');
        if ((dto.isEmergencyOverride || dto.type === BreakType.EMERGENCY) && !canEmergencyOverride) {
          throw new BadRequestException('Emergency break override requires HR/Admin approval permission.');
        }

        // GFE Break Schedule Rules (exempt for Super Admin owner & EXEMPT_USER_EMAILS allowlist):
        // - Morning Break (SHORT_BREAK_1): after 90 mins from check-in, 15 mins max.
        // - Lunch Break (LUNCH): 1:00 PM - 1:45 PM IST window, 45 mins.
        // - Afternoon Break (SHORT_BREAK_2): at/after 3:00 PM IST and after lunch, 15 mins max.
        // - Miscellaneous / Washroom Break (MISCELLANEOUS): UNLIMITED count, 7 mins + 1 min grace (8m max).
        //   Wi-Fi disconnect is permitted during ANY active break.
        const isBreakExempt = isUserExemptFromRestrictions(user);
        if (
          !isBreakExempt &&
          dto.type !== BreakType.MISCELLANEOUS &&
          !dto.isEmergencyOverride &&
          dto.type !== BreakType.EMERGENCY
        ) {
          const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
          const istMins = istNow.getHours() * 60 + istNow.getMinutes(); // 0..1439
          const minsSinceCheckIn = Math.floor((now.getTime() - session.checkInAt.getTime()) / 60_000);

          if (dto.type === BreakType.SHORT_BREAK_1) {
            const alreadyTaken = session.breaks.some((b) => b.type === BreakType.SHORT_BREAK_1);
            if (alreadyTaken) {
              throw new BadRequestException('Morning break (15 mins) has already been taken today.');
            }
            if (minsSinceCheckIn < policy.firstBreakEligibilityMins) {
              throw new BadRequestException(
                `Morning break is allowed only after ${policy.firstBreakEligibilityMins} minutes from check-in (${minsSinceCheckIn}m elapsed).`,
              );
            }
            if (istMins >= 13 * 60) {
              throw new BadRequestException('Morning break window closes at 1:00 PM IST when lunch begins.');
            }
          }

          if (dto.type === BreakType.LUNCH) {
            const lunchTaken = session.breaks.some((b) => b.type === BreakType.LUNCH);
            if (lunchTaken) {
              throw new BadRequestException('Lunch break has already been taken today.');
            }
            const lunchStartMins = 13 * 60; // 1:00 PM IST
            const lunchEndMins = 13 * 60 + 45; // 1:45 PM IST
            if (istMins < lunchStartMins || istMins >= lunchEndMins) {
              throw new BadRequestException(
                'Lunch break (45 mins) is only allowed between 1:00 PM and 1:45 PM IST.',
              );
            }
          }

          if (dto.type === BreakType.SHORT_BREAK_2) {
            const alreadyTaken = session.breaks.some((b) => b.type === BreakType.SHORT_BREAK_2);
            if (alreadyTaken) {
              throw new BadRequestException('Afternoon break (15 mins) has already been taken today.');
            }
            const afternoonStartMins = 15 * 60; // 3:00 PM IST
            if (istMins < afternoonStartMins) {
              throw new BadRequestException(
                'Afternoon break (15 mins) is only allowed at or after 3:00 PM IST.',
              );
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

  async endBreak(user: AuthenticatedUser, dto?: { latitude?: number; longitude?: number; accuracy?: number }) {
    if (!user.employeeId) throw new BadRequestException('Employee profile required');

    const active = await this.prisma.attendanceBreak.findFirst({
      where: { employeeId: user.employeeId, isActive: true },
      include: {
        session: {
          include: {
            employee: { include: { office: true } },
          },
        },
      },
    });
    if (!active) throw new NotFoundException('No active break found');

    const now = new Date();
    const durationMins = Math.max(0, Math.round((now.getTime() - active.startedAt.getTime()) / 60_000));
    const returnState = active.session.wfhApplicationId ? AttendanceState.WFH : AttendanceState.WORKING;
    const isBreakExempt = isUserExemptFromRestrictions(user);

    // Require returning inside the office GPS geofence radius to end any break
    // (exempt for Super Admin, EXEMPT_USER_EMAILS allowlist, and approved WFH sessions)
    if (!isBreakExempt && !active.session.wfhApplicationId) {
      const office =
        active.session.employee.office ??
        (await this.prisma.office.findFirst({ where: { isActive: true } }));

      if (
        office?.latitude !== null &&
        office?.latitude !== undefined &&
        office?.longitude !== null &&
        office?.longitude !== undefined
      ) {
        if (dto?.latitude === undefined || dto?.longitude === undefined) {
          throw new BadRequestException(
            'GPS location is required to end your break. Please turn on location services inside the office radius and try again.',
          );
        }
        const distance = distanceMeters(dto.latitude, dto.longitude, office.latitude, office.longitude);
        const radius = office.geofenceRadiusMeters || 25;
        const accuracyAllowance = Math.min(Math.max(0, Math.round(dto.accuracy ?? 0)), 100);
        if (distance > radius + accuracyAllowance) {
          throw new BadRequestException(
            `You must be back inside the office radius (${radius}m) to end your break. Currently ${distance}m away (GPS ±${Math.round(dto.accuracy ?? 0)}m).`,
          );
        }
      }
    }

    // Miscellaneous / Washroom break: 7 mins allowed + 1 min grace (8 mins total).
    // After minute 8, excess minutes count toward attendance deficit & salary deduction.
    const maxAllowedWithGrace =
      active.type === BreakType.MISCELLANEOUS || active.type === BreakType.AUTO_DISCONNECT
        ? 8
        : active.type === BreakType.LUNCH
          ? 45
          : active.type === BreakType.SHORT_BREAK_1 || active.type === BreakType.SHORT_BREAK_2
            ? 15
            : Number.POSITIVE_INFINITY;

    const excessMins =
      !isBreakExempt && Number.isFinite(maxAllowedWithGrace)
        ? Math.max(0, durationMins - maxAllowedWithGrace)
        : 0;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceBreak.update({
        where: { id: active.id },
        data: { endedAt: now, durationMins, isActive: false },
      });

      await tx.attendanceSession.update({
        where: { id: active.sessionId },
        data: {
          state: returnState,
          ...(excessMins > 0 ? { deficitMins: { increment: excessMins } } : {}),
        },
      });

      await tx.attendanceEvent.create({
        data: {
          sessionId: active.sessionId,
          fromState: active.session.state,
          toState: returnState,
          eventType:
            active.type === BreakType.LUNCH
              ? 'LUNCH_ENDED'
              : active.type === BreakType.MISCELLANEOUS
                ? 'MISC_BREAK_ENDED'
                : 'BREAK_ENDED',
          source: 'WEB',
          actorId: user.id,
          metadata: {
            durationMins,
            excessMins,
            graceIncluded: active.type === BreakType.MISCELLANEOUS ? 1 : 0,
            salaryDeductionTriggered: excessMins > 0,
          },
        },
      });

      if (excessMins > 0) {
        await this.audit.log(
          {
            actorId: user.id,
            actorEmail: user.email,
            action: 'BREAK_EXCESS_DEDUCTION_FLAGGED',
            module: 'breaks',
            entityType: 'AttendanceBreak',
            entityId: active.id,
            afterData: { type: active.type, durationMins, excessMins },
            reason: `${active.type} exceeded allowed limit (${maxAllowedWithGrace}m incl. grace) by ${excessMins}m.`,
          },
          tx,
        );
      }

      return { ...updated, excessMins, salaryDeductionTriggered: excessMins > 0 };
    });
  }

  private isHrOrSuperAdmin(user: AuthenticatedUser): boolean {
    if (user.isSuperAdmin) return true;
    return user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code));
  }

  private isAfter20thIst(): boolean {
    const istNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    return istNow.getDate() >= 20;
  }

  async getActiveBreaks(user: AuthenticatedUser) {
    const isHr = this.isHrOrSuperAdmin(user);
    const after20th = this.isAfter20thIst();

    const allActive = await this.prisma.attendanceBreak.findMany({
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

    // Regular employees can ONLY see how many people are on break — NOT who else is on break.
    // Their own active break is still returned so overrun warnings work (GPS auto-disconnect details hidden before the 20th).
    const visibleItems = isHr
      ? allActive
      : allActive.filter(
          (b) =>
            b.employeeId === user.employeeId &&
            (after20th || b.type !== BreakType.AUTO_DISCONNECT),
        );

    return {
      activeCount: allActive.length,
      maxSimultaneousBreaks: policy?.maxSimultaneousBreaks ?? 2,
      availableSlots: Math.max(0, (policy?.maxSimultaneousBreaks ?? 2) - allActive.length),
      canViewWho: isHr,
      items: visibleItems,
    };
  }

  async getTodayHistory(user: AuthenticatedUser) {
    const today = toWorkDate(new Date());
    const isHr = this.isHrOrSuperAdmin(user);
    const after20th = this.isAfter20thIst();

    const items = await this.prisma.attendanceBreak.findMany({
      where: {
        session: { workDate: today },
        ...(isHr ? {} : { employeeId: user.employeeId || '__none__' }),
        ...(!isHr && !after20th ? { type: { not: BreakType.AUTO_DISCONNECT } } : {}),
      },
      orderBy: { startedAt: 'desc' },
      take: 200,
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            department: { select: { name: true } },
          },
        },
      },
    });
    return items;
  }
}

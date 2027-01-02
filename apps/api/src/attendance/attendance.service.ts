import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ApprovalStatus, AttendanceMethod, AttendanceState, BreakType } from '@prisma/client';
import { ALLOWED_ATTENDANCE_TRANSITIONS, DEFAULT_EXEMPT_EMAILS } from '@gfe/shared';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../common/storage.service';
import { CryptoService } from '../common/crypto.service';
import { AuditService } from '../audit/audit.service';
import { RbacResolverService } from '../rbac/rbac-resolver.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function isUserExemptFromRestrictions(user: AuthenticatedUser): boolean {
  if (user.isSuperAdmin) return true;
  const envList = (process.env.EXEMPT_USER_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const allExempt = new Set<string>([...DEFAULT_EXEMPT_EMAILS, ...envList]);
  return allExempt.has(user.email.trim().toLowerCase());
}

export function toWorkDate(date: Date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function calculateOutsideShiftOvertimeMins(
  checkInAt: Date,
  checkOutAt: Date,
  shiftStartTime = '10:30',
  shiftEndTime = '18:00',
): number {
  const [startH, startM] = shiftStartTime.split(':').map((v) => parseInt(v, 10));
  const [endH, endM] = shiftEndTime.split(':').map((v) => parseInt(v, 10));
  const shiftStartMins = (Number.isFinite(startH) ? startH : 10) * 60 + (Number.isFinite(startM) ? startM : 30);
  const shiftEndMins = (Number.isFinite(endH) ? endH : 18) * 60 + (Number.isFinite(endM) ? endM : 0);

  const inIst = new Date(checkInAt.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const outIst = new Date(checkOutAt.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const checkInIstMins = inIst.getHours() * 60 + inIst.getMinutes();
  const checkOutIstMins = outIst.getHours() * 60 + outIst.getMinutes();

  // Skipping tea breaks or lunch does NOT earn overtime.
  // Only early check-in (before shift start) or staying late after office hours (after shift end) counts.
  const earlyMins = Math.max(0, shiftStartMins - checkInIstMins);
  const lateStayMins = Math.max(0, checkOutIstMins - shiftEndMins);
  return earlyMins + lateStayMins;
}

export function calculateDailyMetrics(params: {
  checkInAt: Date;
  checkOutAt: Date;
  totalBreakMins: number;
  totalLunchMins: number;
  totalIdleMins: number;
  requiredProductiveMins: number;
  scheduledPresenceMins: number;
  breaksPaid: boolean;
  excludeIdleFromProductive: boolean;
}) {
  const grossPresenceMins = Math.max(
    0,
    Math.round((params.checkOutAt.getTime() - params.checkInAt.getTime()) / 60_000),
  );
  const unpaidBreakMins = params.breaksPaid ? 0 : params.totalBreakMins + params.totalLunchMins;
  const idleDeduction = params.excludeIdleFromProductive ? params.totalIdleMins : 0;
  const productiveMins = Math.max(0, grossPresenceMins - unpaidBreakMins - idleDeduction);

  // Strict daily isolation: deficits and overtime NEVER transfer between dates
  const deficitMins = Math.max(0, params.requiredProductiveMins - productiveMins);
  const overtimeMins = Math.max(0, productiveMins - params.requiredProductiveMins);

  return { grossPresenceMins, productiveMins, deficitMins, overtimeMins };
}

@Injectable()
export class AttendanceService implements OnModuleInit, OnModuleDestroy {
  private autoCheckOutTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly rbac: RbacResolverService,
    private readonly realtime: RealtimeGateway,
  ) {}

  onModuleInit() {
    this.autoCheckOutTimer = setInterval(() => {
      void this.autoCheckOutAllAt6Pm().catch(() => {});
    }, 30_000);
  }

  onModuleDestroy() {
    if (this.autoCheckOutTimer) clearInterval(this.autoCheckOutTimer);
  }

  /**
   * Automatically checks out all active checked-in employees at 6:00 PM IST (18:00).
   * Closes any open breaks first and computes daily attendance metrics accurately.
   */
  async autoCheckOutAllAt6Pm() {
    const now = new Date();
    const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const istMins = istNow.getHours() * 60 + istNow.getMinutes();
    const shiftEndMins = 18 * 60; // 6:00 PM IST
    if (istMins < shiftEndMins) return;

    const workDate = toWorkDate(now);
    const openSessions = await this.prisma.attendanceSession.findMany({
      where: {
        workDate,
        checkInAt: { not: null },
        checkOutAt: null,
        state: {
          in: [
            AttendanceState.WORKING,
            AttendanceState.WFH,
            AttendanceState.ON_BREAK,
            AttendanceState.ON_LUNCH,
            AttendanceState.NETWORK_UNKNOWN,
            AttendanceState.PENDING_DISCONNECT,
          ],
        },
      },
      include: {
        policyVersion: true,
        employee: { include: { shiftSchedule: true } },
      },
    });

    if (openSessions.length === 0) return;

    for (const session of openSessions) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const activeBreaks = await tx.attendanceBreak.findMany({
            where: { sessionId: session.id, isActive: true },
          });
          for (const b of activeBreaks) {
            const dur = Math.max(0, Math.round((now.getTime() - b.startedAt.getTime()) / 60_000));
            await tx.attendanceBreak.update({
              where: { id: b.id },
              data: { endedAt: now, durationMins: dur, isActive: false },
            });
          }

          const allBreaks = await tx.attendanceBreak.findMany({ where: { sessionId: session.id } });
          const totalBreakMins = allBreaks
            .filter((b) => b.type !== BreakType.LUNCH)
            .reduce((sum, b) => sum + (b.durationMins ?? 0), 0);
          const totalLunchMins = allBreaks
            .filter((b) => b.type === BreakType.LUNCH)
            .reduce((sum, b) => sum + (b.durationMins ?? 0), 0);

          const metrics = calculateDailyMetrics({
            checkInAt: session.checkInAt!,
            checkOutAt: now,
            totalBreakMins,
            totalLunchMins,
            totalIdleMins: session.totalIdleMins,
            requiredProductiveMins: session.requiredProductiveMins,
            scheduledPresenceMins: session.scheduledPresenceMins,
            breaksPaid: session.policyVersion.breaksPaid,
            excludeIdleFromProductive: session.policyVersion.excludeIdleFromProductive,
          });
          metrics.overtimeMins = calculateOutsideShiftOvertimeMins(
            session.checkInAt!,
            now,
            session.employee?.shiftSchedule?.officeStartTime || '10:30',
            session.employee?.shiftSchedule?.officeEndTime || '18:00',
          );

          await tx.attendanceSession.update({
            where: { id: session.id },
            data: {
              state: AttendanceState.CHECKED_OUT,
              checkOutAt: now,
              totalBreakMins,
              totalLunchMins,
              grossPresenceMins: metrics.grossPresenceMins,
              productiveMins: metrics.productiveMins,
              deficitMins: metrics.deficitMins,
              overtimeMins: metrics.overtimeMins,
            },
          });

          await tx.attendanceEvent.create({
            data: {
              sessionId: session.id,
              fromState: session.state,
              toState: AttendanceState.CHECKED_OUT,
              eventType: 'AUTO_CHECK_OUT_6PM',
              source: 'SYSTEM',
              metadata: { autoCheckedOutAt: now.toISOString(), ...metrics },
            },
          });
        });
      } catch {
        // Ignore concurrent manual check-out
      }
    }

    this.realtime.broadcast('attendance:auto-checkout', {
      count: openSessions.length,
      checkedOutAt: now.toISOString(),
    });
  }

  private async getActivePolicyVersion(employeeId: string) {
    const emp = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        team: { select: { attendancePolicyId: true } },
        department: { select: { attendancePolicyId: true } },
      },
    });
    const policyId = emp?.team?.attendancePolicyId ?? emp?.department?.attendancePolicyId;
    if (policyId) {
      const version = await this.prisma.attendancePolicyVersion.findFirst({
        where: { policyId, isActive: true },
        orderBy: { versionNumber: 'desc' },
      });
      if (version) return version;
    }
    const defaultPolicy = await this.prisma.attendancePolicy.findFirst({
      where: { isDefault: true },
      include: { versions: { where: { isActive: true }, orderBy: { versionNumber: 'desc' }, take: 1 } },
    });
    if (!defaultPolicy?.versions[0]) {
      throw new BadRequestException('No active attendance policy version configured');
    }
    return defaultPolicy.versions[0];
  }

  async checkIn(
    user: AuthenticatedUser,
    dto: {
      deviceId?: string;
      imageBase64?: string;
      imageMimeType?: string;
      latitude?: number;
      longitude?: number;
      accuracy?: number;
      clientIp: string;
    },
  ) {
    if (!user.employeeId) throw new BadRequestException('User account is not linked to an employee profile');

    const employee = await this.prisma.employee.findUnique({
      where: { id: user.employeeId },
      include: {
        department: { select: { code: true, name: true } },
        office: { include: { networks: { where: { isActive: true } } } },
        shiftSchedule: true,
      },
    });
    if (!employee || (employee.status !== 'ACTIVE' && employee.status !== 'PROBATION')) {
      throw new ForbiddenException('Only active employees can check in');
    }

    const isExempt = isUserExemptFromRestrictions(user);

    const workDate = toWorkDate(new Date());
    const existing = await this.prisma.attendanceSession.findUnique({
      where: { employeeId_workDate: { employeeId: employee.id, workDate } },
    });
    if (existing && existing.checkInAt) {
      throw new ConflictException('Already checked in for today');
    }

    const policyVersion = await this.getActivePolicyVersion(employee.id);

    // Date-specific WFH authorization check
    const approvedWfh = await this.prisma.wFHApplication.findFirst({
      where: {
        employeeId: employee.id,
        wfhDate: workDate,
        status: ApprovalStatus.APPROVED,
      },
    });

    // Pure GPS-only Office Geofencing (IP system completely removed).
    // Exempt for Super Admin & EXEMPT_USER_EMAILS allowlist.
    const targetOffice =
      employee.office ??
      (await this.prisma.office.findFirst({
        where: { isActive: true },
      }));

    if (!isExempt && !approvedWfh) {
      const geofenceConfigured = Boolean(
        targetOffice?.latitude !== null &&
          targetOffice?.latitude !== undefined &&
          targetOffice?.longitude !== null &&
          targetOffice?.longitude !== undefined,
      );
      if (geofenceConfigured) {
        if (dto.latitude === undefined || dto.longitude === undefined) {
          throw new ForbiddenException(
            'GPS Location is mandatory to check in. Please turn ON Location access in your device/browser and try again.',
          );
        }
        const dist = distanceMeters(
          dto.latitude,
          dto.longitude,
          targetOffice!.latitude!,
          targetOffice!.longitude!,
        );
        const radius = targetOffice!.geofenceRadiusMeters || 25;
        const accuracyAllowance = Math.min(Math.max(0, Math.round(dto.accuracy ?? 0)), 100);
        if (dist > radius + accuracyAllowance) {
          throw new ForbiddenException(
            `Outside office location (${dist}m away; max ${radius}m allowed, GPS accuracy ±${Math.round(dto.accuracy ?? 0)}m). Please check in from inside the office or apply for WFH.`,
          );
        }
      }
    }

    // Image verification & saving:
    // - Non-exempt users MUST provide a fresh check-in photo when required by policy.
    // - Exempt users (Super Admin & allowlist) are NOT required to upload a photo,
    //   but if they DO capture/upload one, it is saved and shown normally.
    let imageKey: string | null = null;
    let imageHash: string | null = null;
    if (!isExempt && policyVersion.requireCheckInImage && !dto.imageBase64) {
      throw new BadRequestException('Fresh check-in photograph is required by policy');
    }
    if (dto.imageBase64) {
      const cleanBase64 = dto.imageBase64.replace(/^data:image\/\w+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.length < 100) {
        throw new BadRequestException('Invalid check-in image payload');
      }
      if (!isExempt) {
        imageHash = this.crypto.sha256(buffer);
        const reused = await this.prisma.attendanceSession.findUnique({
          where: { checkInImageHash: imageHash },
        });
        if (reused) {
          throw new ConflictException('Check-in image reuse detected. Capture a fresh photograph.');
        }
      }
      const stored = await this.storage.putObject('attendance-evidence', 'jpg', buffer);
      imageKey = stored.key;
    }

    const now = new Date();
    const targetState = approvedWfh ? AttendanceState.WFH : AttendanceState.WORKING;
    const method = approvedWfh ? AttendanceMethod.WFH_APPROVED : AttendanceMethod.OFFICE_WIFI_IMAGE;

    // Late arrival, 15-min relaxation time, 2-day cooldown & automatic Half Day (exempt for Super Admin & Development)
    let lateArrivalMins = 0;
    let usedRelaxation = false;
    let isHalfDay = false;
    if (!isExempt) {
      const startTimeStr = employee.shiftSchedule?.officeStartTime || '10:30';
      const [startH, startM] = startTimeStr.split(':').map((v) => parseInt(v, 10));
      const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
      const istNowMins = istNow.getHours() * 60 + istNow.getMinutes();
      const istDayOfMonth = istNow.getDate();

      // Check-in window rule:
      // Days 1–19: check-in is only allowed from 10:00 AM IST onwards (10:00–10:30 AM regular, 10:31–10:44 AM grace).
      // From the 20th of the month onwards: early check-in before 10:00 AM is allowed to complete deduction recovery time.
      const earlyCheckInAllowedFrom = 10 * 60; // 10:00 AM IST
      if (istDayOfMonth < 20 && istNowMins < earlyCheckInAllowedFrom) {
        throw new BadRequestException(
          'Check-in opens at 10:00 AM IST (10:00 AM – 10:30 AM). Early check-in is only available from the 20th of the month.',
        );
      }

      const shiftStartMins = (Number.isFinite(startH) ? startH : 10) * 60 + (Number.isFinite(startM) ? startM : 30);
      lateArrivalMins = Math.max(0, istNowMins - shiftStartMins);

      if (lateArrivalMins >= 15) {
        // 15 minutes or more late => automatically marked as Half Day
        isHalfDay = true;
      } else if (lateArrivalMins > 0) {
        // Check 2-day relaxation cooldown (cannot use next day; eligible again after 2 days)
        const cooldownStart = new Date(workDate.getTime() - 2 * 86_400_000);
        const recentRelaxation = await this.prisma.attendanceSession.findFirst({
          where: {
            employeeId: employee.id,
            usedRelaxation: true,
            workDate: { gte: cooldownStart, lt: workDate },
          },
          orderBy: { workDate: 'desc' },
        });
        if (recentRelaxation) {
          // Cooldown active => lateness cannot use relaxation, marked Half Day
          isHalfDay = true;
        } else {
          usedRelaxation = true;
        }
      }
    }

    const session = await this.prisma.$transaction(async (tx) => {
      const s = await tx.attendanceSession.upsert({
        where: { employeeId_workDate: { employeeId: employee.id, workDate } },
        create: {
          employeeId: employee.id,
          workDate,
          policyVersionId: policyVersion.id,
          deviceId: dto.deviceId ?? null,
          wfhApplicationId: approvedWfh?.id ?? null,
          state: targetState,
          method,
          checkInAt: now,
          checkInIp: dto.clientIp,
          checkInImageKey: imageKey,
          checkInImageHash: imageHash,
          lateArrivalMins,
          usedRelaxation,
          isHalfDay,
          requiredProductiveMins: user.isSuperAdmin ? 0 : policyVersion.requiredProductiveMins,
          scheduledPresenceMins: user.isSuperAdmin ? 0 : policyVersion.scheduledPresenceMins,
        },
        update: {
          state: targetState,
          method,
          checkInAt: now,
          checkInIp: dto.clientIp,
          checkInImageKey: imageKey,
          checkInImageHash: imageHash,
          lateArrivalMins,
          usedRelaxation,
          isHalfDay,
          wfhApplicationId: approvedWfh?.id ?? null,
        },
      });

      await tx.attendanceEvent.create({
        data: {
          sessionId: s.id,
          fromState: AttendanceState.NOT_CHECKED_IN,
          toState: targetState,
          eventType: approvedWfh ? 'WFH_CHECK_IN' : 'OFFICE_CHECK_IN',
          source: 'WEB',
          actorId: user.id,
          metadata: { clientIp: dto.clientIp, deviceId: dto.deviceId ?? null },
        },
      });

      return s;
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'ATTENDANCE_CHECK_IN',
      module: 'attendance',
      entityType: 'AttendanceSession',
      entityId: session.id,
      afterData: { state: targetState, method, workDate: workDate.toISOString(), lateArrivalMins, usedRelaxation, isHalfDay },
      ipAddress: dto.clientIp,
    });

    // Late Grace Limit Alert: if employee uses late grace time more than 2 times in a month, alert HR & Super Admin
    if (usedRelaxation && !isExempt) {
      const monthStart = new Date(Date.UTC(workDate.getUTCFullYear(), workDate.getUTCMonth(), 1));
      const monthEnd = new Date(Date.UTC(workDate.getUTCFullYear(), workDate.getUTCMonth() + 1, 1));
      const graceSessions = await this.prisma.attendanceSession.findMany({
        where: {
          employeeId: employee.id,
          usedRelaxation: true,
          workDate: { gte: monthStart, lt: monthEnd },
        },
        orderBy: { workDate: 'asc' },
        select: { workDate: true, lateArrivalMins: true },
      });

      const graceCount = graceSessions.length;
      if (graceCount > 2) {
        const monthLabel = workDate.toLocaleString('en-IN', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        });
        const totalLateMins = graceSessions.reduce((sum, s) => sum + s.lateArrivalMins, 0);
        const datesList = graceSessions
          .map((s) => `${s.workDate.toISOString().slice(0, 10)} (${s.lateArrivalMins}m)`)
          .join(', ');

        const recipients = await this.prisma.user.findMany({
          where: {
            isActive: true,
            deletedAt: null,
            userRoles: {
              some: {
                role: { code: { in: ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'] } },
              },
            },
          },
          select: { id: true },
        });

        const alertTitle = `Late Grace Alert: ${employee.fullName} (${graceCount}x in ${monthLabel})`;
        const alertMessage = `${employee.fullName} (${employee.employeeCode}) has used late grace time ${graceCount} times this month (total ${totalLateMins}m late). Dates: ${datesList}.`;

        if (recipients.length > 0) {
          await this.prisma.notification.createMany({
            data: recipients.map((r) => ({
              userId: r.id,
              title: alertTitle,
              message: alertMessage,
              type: 'ALERT',
              link: '/dashboard',
            })),
          });
        }

        await this.audit.log({
          actorId: user.id,
          actorEmail: user.email,
          action: 'LATE_GRACE_LIMIT_EXCEEDED',
          module: 'attendance',
          entityType: 'Employee',
          entityId: employee.id,
          afterData: {
            employeeCode: employee.employeeCode,
            fullName: employee.fullName,
            graceCount,
            totalLateMins,
            monthLabel,
            dates: graceSessions.map((s) => ({
              date: s.workDate.toISOString().slice(0, 10),
              lateArrivalMins: s.lateArrivalMins,
            })),
          },
        });

        this.realtime.broadcast('attendance:late-grace-alert', {
          employeeId: employee.id,
          employeeCode: employee.employeeCode,
          fullName: employee.fullName,
          count: graceCount,
          totalLateMins,
          lateArrivalMins,
          monthLabel,
          title: alertTitle,
          message: alertMessage,
        });
      }
    }

    return session;
  }

  async checkOut(user: AuthenticatedUser, clientIp?: string) {
    if (!user.employeeId) throw new BadRequestException('User account is not linked to an employee profile');

    const workDate = toWorkDate(new Date());
    const session = await this.prisma.attendanceSession.findUnique({
      where: { employeeId_workDate: { employeeId: user.employeeId, workDate } },
      include: { policyVersion: true, breaks: true, employee: { include: { shiftSchedule: true } } },
    });

    if (!session || !session.checkInAt) {
      throw new BadRequestException('No active check-in session found for today');
    }
    if (session.state === AttendanceState.CHECKED_OUT || session.checkOutAt) {
      throw new ConflictException('Already checked out for today');
    }

    const allowed = ALLOWED_ATTENDANCE_TRANSITIONS[session.state] ?? [];
    if (!allowed.includes(AttendanceState.CHECKED_OUT)) {
      throw new BadRequestException(`Cannot check out from state ${session.state}`);
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      // Close any active breaks automatically on check-out
      const activeBreaks = await tx.attendanceBreak.findMany({
        where: { sessionId: session.id, isActive: true },
      });
      for (const b of activeBreaks) {
        const dur = Math.max(0, Math.round((now.getTime() - b.startedAt.getTime()) / 60_000));
        await tx.attendanceBreak.update({
          where: { id: b.id },
          data: { endedAt: now, durationMins: dur, isActive: false },
        });
      }

      const allBreaks = await tx.attendanceBreak.findMany({ where: { sessionId: session.id } });
      const totalBreakMins = allBreaks
        .filter((b) => b.type !== BreakType.LUNCH)
        .reduce((sum, b) => sum + (b.durationMins ?? 0), 0);
      const totalLunchMins = allBreaks
        .filter((b) => b.type === BreakType.LUNCH)
        .reduce((sum, b) => sum + (b.durationMins ?? 0), 0);

      const metrics = calculateDailyMetrics({
        checkInAt: session.checkInAt!,
        checkOutAt: now,
        totalBreakMins,
        totalLunchMins,
        totalIdleMins: session.totalIdleMins,
        requiredProductiveMins: session.requiredProductiveMins,
        scheduledPresenceMins: session.scheduledPresenceMins,
        breaksPaid: session.policyVersion.breaksPaid,
        excludeIdleFromProductive: session.policyVersion.excludeIdleFromProductive,
      });

      // Strict overtime rule: skipping tea/lunch breaks NEVER counts as overtime.
      // Only early check-in or working late after office hours counts toward overtime/recovery.
      metrics.overtimeMins = calculateOutsideShiftOvertimeMins(
        session.checkInAt!,
        now,
        session.employee?.shiftSchedule?.officeStartTime || '10:30',
        session.employee?.shiftSchedule?.officeEndTime || '18:00',
      );

      const closed = await tx.attendanceSession.update({
        where: { id: session.id },
        data: {
          state: AttendanceState.CHECKED_OUT,
          checkOutAt: now,
          totalBreakMins,
          totalLunchMins,
          grossPresenceMins: metrics.grossPresenceMins,
          productiveMins: metrics.productiveMins,
          deficitMins: metrics.deficitMins,
          overtimeMins: metrics.overtimeMins,
        },
      });

      await tx.attendanceEvent.create({
        data: {
          sessionId: session.id,
          fromState: session.state,
          toState: AttendanceState.CHECKED_OUT,
          eventType: 'CHECK_OUT',
          source: 'WEB',
          actorId: user.id,
          metadata: metrics,
        },
      });

      return closed;
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'ATTENDANCE_CHECK_OUT',
      module: 'attendance',
      entityType: 'AttendanceSession',
      entityId: session.id,
      afterData: {
        productiveMins: updated.productiveMins,
        deficitMins: updated.deficitMins,
        overtimeMins: updated.overtimeMins,
      },
      ipAddress: clientIp,
    });

    return updated;
  }

  async findSessions(user: AuthenticatedUser, filters: { date?: string; employeeId?: string; departmentId?: string }) {
    const isHrOrAdmin =
      user.isSuperAdmin ||
      user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code));
    const isDeptHead = user.roles.some((r) => r.code === 'DEPARTMENT_HEAD');
    const isTeamLeader = user.roles.some((r) => r.code === 'TEAM_LEADER');

    const where: Record<string, unknown> = {};
    if (filters.date) {
      where.workDate = toWorkDate(new Date(filters.date));
    }
    if (filters.employeeId) {
      where.employeeId = filters.employeeId;
    }

    // Strict hard scoping:
    // - HR / Admin / Super Admin: full company visibility
    // - Department Head: own department only
    // - Team Leader: own team members only (plus self)
    // - Employee: self only
    if (!isHrOrAdmin) {
      if (isDeptHead && user.departmentId) {
        where.employee = { departmentId: user.departmentId };
      } else if (isTeamLeader) {
        where.employee = user.teamId
          ? { teamId: user.teamId }
          : { id: user.employeeId || '__none__' };
      } else {
        where.employeeId = user.employeeId || '__none__';
      }
    }

    const sessions = await this.prisma.attendanceSession.findMany({
      where,
      orderBy: [{ workDate: 'desc' }, { checkInAt: 'desc' }],
      take: 200,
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
        breaks: true,
      },
    });

    if (isHrOrAdmin || isDeptHead || isTeamLeader) {
      return sessions;
    }
    return sessions.filter((s) => this.rbac.canAccessEmployee(user, 'attendance.read', s.employee));
  }

  async correctSession(
    user: AuthenticatedUser,
    sessionId: string,
    dto: { checkInAt?: string; checkOutAt?: string; state?: AttendanceState; reason: string },
  ) {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: { employee: { include: { shiftSchedule: true } }, policyVersion: true },
    });
    if (!session) throw new NotFoundException('Attendance session not found');
    if (session.employeeId === user.employeeId && !user.isSuperAdmin) {
      throw new ForbiddenException('Employees cannot correct their own attendance records');
    }

    const nextCheckIn = dto.checkInAt ? new Date(dto.checkInAt) : session.checkInAt;
    const nextCheckOut = dto.checkOutAt ? new Date(dto.checkOutAt) : session.checkOutAt;

    let metricsUpdate = {};
    if (nextCheckIn && nextCheckOut) {
      const m = calculateDailyMetrics({
        checkInAt: nextCheckIn,
        checkOutAt: nextCheckOut,
        totalBreakMins: session.totalBreakMins,
        totalLunchMins: session.totalLunchMins,
        totalIdleMins: session.totalIdleMins,
        requiredProductiveMins: session.requiredProductiveMins,
        scheduledPresenceMins: session.scheduledPresenceMins,
        breaksPaid: session.policyVersion.breaksPaid,
        excludeIdleFromProductive: session.policyVersion.excludeIdleFromProductive,
      });
      m.overtimeMins = calculateOutsideShiftOvertimeMins(
        nextCheckIn,
        nextCheckOut,
        session.employee?.shiftSchedule?.officeStartTime || '10:30',
        session.employee?.shiftSchedule?.officeEndTime || '18:00',
      );
      metricsUpdate = m;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const s = await tx.attendanceSession.update({
        where: { id: sessionId },
        data: {
          checkInAt: nextCheckIn,
          checkOutAt: nextCheckOut,
          state: dto.state ?? session.state,
          isCorrected: true,
          correctionReason: dto.reason,
          correctedById: user.id,
          ...metricsUpdate,
        },
      });

      await tx.attendanceEvent.create({
        data: {
          sessionId,
          fromState: session.state,
          toState: s.state,
          eventType: 'HR_MANUAL_CORRECTION',
          source: 'HR_ADMIN',
          actorId: user.id,
          metadata: { reason: dto.reason, ...metricsUpdate },
        },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'ATTENDANCE_CORRECTED',
          module: 'attendance',
          entityType: 'AttendanceSession',
          entityId: sessionId,
          beforeData: {
            state: session.state,
            checkInAt: session.checkInAt,
            checkOutAt: session.checkOutAt,
          },
          afterData: {
            state: s.state,
            checkInAt: s.checkInAt,
            checkOutAt: s.checkOutAt,
          },
          reason: dto.reason,
        },
        tx,
      );

      return s;
    });

    return updated;
  }

  async getMyWorkspace(user: AuthenticatedUser) {
    const now = new Date();
    const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const workDate = toWorkDate(now);
    const monthStart = new Date(Date.UTC(istNow.getFullYear(), istNow.getMonth(), 1));
    const monthEnd = new Date(Date.UTC(istNow.getFullYear(), istNow.getMonth() + 1, 1));
    const isHr =
      user.isSuperAdmin ||
      user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code));
    const after20th = istNow.getDate() >= 20;

    const notifications = await this.prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, title: true, message: true, type: true, isRead: true, createdAt: true, link: true },
    });

    if (!user.employeeId) {
      return {
        serverNow: now.toISOString(),
        hasEmployeeProfile: false,
        notifications,
      };
    }

    const [employee, todaySession, monthSessions, recentLeaves, recentWfh] = await Promise.all([
      this.prisma.employee.findUnique({
        where: { id: user.employeeId },
        select: {
          fullName: true,
          employeeCode: true,
          designation: true,
          shiftSchedule: { select: { officeStartTime: true, officeEndTime: true, name: true } },
        },
      }),
      this.prisma.attendanceSession.findUnique({
        where: { employeeId_workDate: { employeeId: user.employeeId, workDate } },
        include: {
          breaks: {
            orderBy: { startedAt: 'asc' },
            select: { id: true, type: true, startedAt: true, endedAt: true, durationMins: true, isActive: true },
          },
        },
      }),
      this.prisma.attendanceSession.findMany({
        where: { employeeId: user.employeeId, workDate: { gte: monthStart, lt: monthEnd } },
        select: { state: true, isHalfDay: true, usedRelaxation: true, productiveMins: true, deficitMins: true, overtimeMins: true },
      }),
      this.prisma.leaveApplication.findMany({
        where: { employeeId: user.employeeId },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { id: true, startDate: true, endDate: true, status: true, leaveType: { select: { name: true } } },
      }),
      this.prisma.wFHApplication.findMany({
        where: { employeeId: user.employeeId },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { id: true, wfhDate: true, status: true, reason: true },
      }),
    ]);

    const shiftStart = employee?.shiftSchedule?.officeStartTime || '10:30';
    const shiftEnd = employee?.shiftSchedule?.officeEndTime || '18:00';
    const breakLimits: Record<string, number> = {
      SHORT_BREAK_1: 15,
      SHORT_BREAK_2: 15,
      LUNCH: 45,
      MISCELLANEOUS: 7,
      AUTO_DISCONNECT: 8,
    };

    const rawActiveBreak = todaySession?.breaks.find((b) => b.isActive) ?? null;
    const hideAutoBreak = rawActiveBreak?.type === BreakType.AUTO_DISCONNECT && !isHr && !after20th;
    const activeBreak = rawActiveBreak && !hideAutoBreak
      ? {
          id: rawActiveBreak.id,
          type: rawActiveBreak.type,
          startedAt: rawActiveBreak.startedAt.toISOString(),
          limitMins: breakLimits[rawActiveBreak.type] ?? 15,
        }
      : null;

    const todayBreaks = (todaySession?.breaks ?? []).filter(
      (b) => isHr || after20th || b.type !== BreakType.AUTO_DISCONNECT,
    );
    const takenTypes = new Set(todayBreaks.map((b) => b.type));
    const istMins = istNow.getHours() * 60 + istNow.getMinutes();

    let nextEligibleBreak = 'Washroom / Misc (7m) anytime';
    if (!todaySession?.checkInAt || todaySession.state === AttendanceState.CHECKED_OUT) {
      nextEligibleBreak = 'Check in to start breaks';
    } else if (!takenTypes.has(BreakType.SHORT_BREAK_1) && istMins < 13 * 60) {
      nextEligibleBreak = 'Morning Break (15m) — 90m after check-in (until 1:00 PM IST)';
    } else if (!takenTypes.has(BreakType.LUNCH) && istMins < 13 * 60 + 45) {
      nextEligibleBreak = 'Lunch Break (45m) — 1:00 PM to 1:45 PM IST (auto-starts)';
    } else if (!takenTypes.has(BreakType.SHORT_BREAK_2)) {
      nextEligibleBreak =
        istMins >= 15 * 60
          ? 'Afternoon Break (15m) — Available now'
          : 'Afternoon Break (15m) — Available from 3:00 PM IST';
    }

    const totalBreakMinsToday = todayBreaks.reduce((s, b) => s + (b.durationMins ?? 0), 0);

    // Expected checkout timestamp based on shift end IST today
    const [endH, endM] = shiftEnd.split(':').map((v) => parseInt(v, 10));
    const expectedCheckOutAt = new Date(
      Date.UTC(
        istNow.getFullYear(),
        istNow.getMonth(),
        istNow.getDate(),
        (Number.isFinite(endH) ? endH : 18) - 5,
        (Number.isFinite(endM) ? endM : 0) - 30,
      ),
    );

    const presentDays = monthSessions.length;
    const halfDays = monthSessions.filter((s) => s.isHalfDay).length;
    const graceDays = monthSessions.filter((s) => s.usedRelaxation).length;
    const totalProductiveMins = monthSessions.reduce((s, a) => s + a.productiveMins, 0);

    return {
      serverNow: now.toISOString(),
      hasEmployeeProfile: true,
      timezone: 'Asia/Kolkata',
      isExempt: isUserExemptFromRestrictions(user),
      employee: {
        fullName: employee?.fullName ?? user.email,
        employeeCode: employee?.employeeCode ?? '',
        designation: employee?.designation ?? 'Team Member',
        shiftStart,
        shiftEnd,
      },
      today: todaySession
        ? {
            state: todaySession.state,
            checkInAt: todaySession.checkInAt?.toISOString() ?? null,
            checkOutAt: todaySession.checkOutAt?.toISOString() ?? null,
            expectedCheckOutAt: expectedCheckOutAt.toISOString(),
            totalBreakMinsToday,
            breaksTakenCount: todayBreaks.length,
            isHalfDay: todaySession.isHalfDay,
            usedRelaxation: todaySession.usedRelaxation,
            lateArrivalMins: todaySession.lateArrivalMins,
          }
        : {
            state: AttendanceState.NOT_CHECKED_IN,
            checkInAt: null,
            checkOutAt: null,
            expectedCheckOutAt: expectedCheckOutAt.toISOString(),
            totalBreakMinsToday: 0,
            breaksTakenCount: 0,
            isHalfDay: false,
            usedRelaxation: false,
            lateArrivalMins: 0,
          },
      activeBreak,
      nextEligibleBreak,
      monthly: {
        presentDays,
        halfDays,
        graceDays,
        totalProductiveMins,
      },
      recentLeaves,
      recentWfh,
      notifications,
    };
  }

  async getMyRecoverySummary(user: AuthenticatedUser) {
    const now = new Date();
    const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const currentDayIst = istNow.getDate();
    const isAfter20th = currentDayIst >= 20;
    const isHrOrAdmin =
      user.isSuperAdmin ||
      user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code));
    const monthLabel = istNow.toLocaleString('en-IN', { month: 'long', year: 'numeric' });

    if (!user.employeeId) {
      return {
        visible: false,
        isAfter20th,
        currentDayIst,
        monthLabel,
        message: 'No employee profile linked to this account.',
      };
    }

    // Employees can ONLY see deduction time and recovery progress from the 20th of the month onwards.
    if (!isAfter20th && !isHrOrAdmin) {
      return {
        visible: false,
        isAfter20th: false,
        currentDayIst,
        monthLabel,
        message: `Deduction time and extra-time recovery tracking unlock on the 20th of ${monthLabel}.`,
      };
    }

    const monthStart = new Date(Date.UTC(istNow.getFullYear(), istNow.getMonth(), 1));
    const monthEnd = new Date(Date.UTC(istNow.getFullYear(), istNow.getMonth() + 1, 1));
    const sessions = await this.prisma.attendanceSession.findMany({
      where: {
        employeeId: user.employeeId,
        workDate: { gte: monthStart, lt: monthEnd },
      },
      orderBy: { workDate: 'asc' },
      select: {
        workDate: true,
        checkInAt: true,
        checkOutAt: true,
        deficitMins: true,
        overtimeMins: true,
        breaks: {
          where: { isActive: false },
          orderBy: { startedAt: 'asc' },
          select: {
            type: true,
            startedAt: true,
            endedAt: true,
            durationMins: true,
            reason: true,
          },
        },
      },
    });

    const totalDeficitMins = sessions.reduce((sum, s) => sum + s.deficitMins, 0);
    // Strict rule: deduction CANNOT be completed on the same day it occurred;
    // only extra time on clean days (deficitMins === 0) from the 20th onwards counts toward recovery.
    const post20thOvertimeMins = sessions
      .filter((s) => s.workDate.getUTCDate() >= 20 && s.deficitMins === 0)
      .reduce((sum, s) => sum + s.overtimeMins, 0);
    const recoveredMins = Math.min(totalDeficitMins, post20thOvertimeMins);
    const remainingDeductionMins = Math.max(0, totalDeficitMins - recoveredMins);
    const completionPercent =
      totalDeficitMins === 0 ? 100 : Math.min(100, Math.round((recoveredMins / totalDeficitMins) * 100));

    // hr@guardianfinancialexperts.com works Monday–Friday only; all other employees work Monday–Saturday.
    const isMonFriOnly = user.email.trim().toLowerCase() === 'hr@guardianfinancialexperts.com';
    const lastDayOfMonth = new Date(istNow.getFullYear(), istNow.getMonth() + 1, 0).getDate();
    const startPlanDay = Math.max(currentDayIst, 20);
    let remainingWorkingDays = 0;
    for (let d = startPlanDay; d <= lastDayOfMonth; d++) {
      const dow = new Date(istNow.getFullYear(), istNow.getMonth(), d).getDay();
      if (dow === 0) continue; // Sunday off for everyone
      if (isMonFriOnly && dow === 6) continue; // Saturday off for HR
      remainingWorkingDays += 1;
    }
    remainingWorkingDays = Math.max(1, remainingWorkingDays);
    const dailyOvertimeTargetMins =
      remainingDeductionMins > 0 ? Math.ceil(remainingDeductionMins / remainingWorkingDays) : 0;

    const fmtIstTime = (d?: Date | null) =>
      d
        ? d.toLocaleTimeString('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          })
        : '—';

    const breakLabel: Record<string, string> = {
      SHORT_BREAK_1: 'Morning Break Exceeded',
      SHORT_BREAK_2: 'Afternoon Break Exceeded',
      LUNCH: 'Lunch Break Exceeded',
      MISCELLANEOUS: 'Washroom / Misc Break Exceeded',
      AUTO_DISCONNECT: 'GPS Off / Outside Office Break',
    };

    const breakLimit: Record<string, number> = {
      SHORT_BREAK_1: 15,
      SHORT_BREAK_2: 15,
      LUNCH: 45,
      MISCELLANEOUS: 8,
      AUTO_DISCONNECT: 8,
    };

    const dailyDetails: Array<{
      date: string;
      time: string;
      kind: 'DEDUCTION' | 'RECOVERY';
      reason: string;
      minutes: number;
    }> = [];

    for (const s of sessions) {
      const dateStr = s.workDate.toISOString().slice(0, 10);
      let breakExcessTotal = 0;

      for (const b of s.breaks) {
        const limit = breakLimit[b.type];
        const dur = b.durationMins ?? 0;
        if (limit !== undefined && dur > limit) {
          const excess = dur - limit;
          breakExcessTotal += excess;
          dailyDetails.push({
            date: dateStr,
            time: `${fmtIstTime(b.startedAt)} – ${fmtIstTime(b.endedAt)}`,
            kind: 'DEDUCTION',
            reason: breakLabel[b.type] || b.reason || 'Break limit exceeded',
            minutes: excess,
          });
        }
      }

      const remainingShiftDeficit = Math.max(0, s.deficitMins - breakExcessTotal);
      if (remainingShiftDeficit > 0) {
        dailyDetails.push({
          date: dateStr,
          time: `${fmtIstTime(s.checkInAt)} – ${fmtIstTime(s.checkOutAt)}`,
          kind: 'DEDUCTION',
          reason: 'Working time deficit',
          minutes: remainingShiftDeficit,
        });
      }

      if (s.workDate.getUTCDate() >= 20 && s.overtimeMins > 0 && s.deficitMins === 0) {
        dailyDetails.push({
          date: dateStr,
          time: `${fmtIstTime(s.checkInAt)} – ${fmtIstTime(s.checkOutAt)}`,
          kind: 'RECOVERY',
          reason: 'Extra time completed (post-20th)',
          minutes: s.overtimeMins,
        });
      }
    }

    return {
      visible: true,
      isAfter20th,
      currentDayIst,
      monthLabel,
      totalDeficitMins,
      post20thOvertimeMins,
      recoveredMins,
      remainingDeductionMins,
      completionPercent,
      remainingWorkingDays,
      dailyOvertimeTargetMins,
      dailyDetails,
    };
  }

  async getCheckInImage(user: AuthenticatedUser, sessionId: string): Promise<Buffer> {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: { employee: { select: { id: true, departmentId: true, teamId: true } } },
    });
    if (!session) throw new NotFoundException('Attendance session not found');
    if (!this.rbac.canAccessEmployee(user, 'attendance.read', session.employee)) {
      throw new ForbiddenException('Not authorized to view this check-in photograph');
    }
    if (!session.checkInImageKey) {
      throw new NotFoundException('No check-in photograph attached to this session');
    }
    try {
      return await this.storage.getObject(session.checkInImageKey);
    } catch {
      throw new NotFoundException('Check-in photograph file is unavailable in server storage.');
    }
  }

  /**
   * Live GPS location heartbeat from employee browser/PWA.
   * - If location is OFF or outside office radius while WORKING -> auto-starts AUTO_DISCONNECT break.
   * - If location returns ON inside office radius while on AUTO_DISCONNECT -> closes break;
   *   any duration exceeding 8 minutes adds excess minutes to deficitMins for salary deduction.
   * - Exempt for Super Admin & EXEMPT_USER_EMAILS allowlist and approved WFH sessions.
   */
  async reportLocationStatus(
    user: AuthenticatedUser,
    dto: { locationEnabled: boolean; latitude?: number; longitude?: number; accuracy?: number },
  ) {
    if (!user.employeeId || isUserExemptFromRestrictions(user)) {
      return { status: 'EXEMPT', autoBreakActive: false };
    }

    const workDate = toWorkDate(new Date());
    const session = await this.prisma.attendanceSession.findUnique({
      where: { employeeId_workDate: { employeeId: user.employeeId, workDate } },
      include: {
        employee: { include: { office: true } },
        breaks: { where: { isActive: true }, take: 1 },
      },
    });

    if (!session || !session.checkInAt || session.state === AttendanceState.CHECKED_OUT) {
      return { status: 'NOT_WORKING', autoBreakActive: false };
    }

    // Approved WFH employees don't require office radius tracking
    if (session.wfhApplicationId) {
      return { status: 'WFH_EXEMPT', autoBreakActive: false };
    }

    const office =
      session.employee.office ??
      (await this.prisma.office.findFirst({ where: { isActive: true } }));

    let isInsideOffice = dto.locationEnabled;
    let distance: number | null = null;
    if (
      dto.locationEnabled &&
      dto.latitude !== undefined &&
      dto.longitude !== undefined &&
      office?.latitude !== null &&
      office?.latitude !== undefined &&
      office?.longitude !== null &&
      office?.longitude !== undefined
    ) {
      distance = distanceMeters(dto.latitude, dto.longitude, office.latitude, office.longitude);
      const radius = office.geofenceRadiusMeters || 25;
      const rawAccuracy = Math.max(0, Math.round(dto.accuracy ?? 0));

      // Indoor cell-tower/Wi-Fi fallback readings with coarse uncertainty (>150m) cannot prove
      // someone left the office — skip false auto-break triggers instead of penalizing indoor users.
      if (rawAccuracy > 150) {
        const existingAuto = session.breaks[0];
        return {
          status: 'LOW_ACCURACY_SKIP',
          autoBreakActive: Boolean(existingAuto && existingAuto.type === BreakType.AUTO_DISCONNECT),
          distance,
          accuracy: rawAccuracy,
        };
      }

      const accuracyAllowance = Math.min(rawAccuracy, 100);
      isInsideOffice = distance <= radius + accuracyAllowance;
    }

    const activeBreak = session.breaks[0];
    const now = new Date();

    // Employees may turn GPS/Location OFF ONLY during Lunch Time (1:00 PM – 1:45 PM IST).
    const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const istMins = istNow.getHours() * 60 + istNow.getMinutes();
    const isLunchWindow = istMins >= 13 * 60 && istMins < 13 * 60 + 45;

    if (!isInsideOffice && isLunchWindow) {
      return { status: 'LUNCH_GPS_EXEMPT', autoBreakActive: false };
    }

    // Special Owner Early Release (TODAY ONLY: 2027-01-02):
    // If an employee leaves the office GPS radius today, automatically check them out cleanly
    // with deficitMins = 0 so no incomplete-time penalty shows after the 20th.
    const isTodayEarlyRelease = workDate.toISOString().slice(0, 10) === '2027-01-02';
    if (isTodayEarlyRelease && !isInsideOffice && dto.locationEnabled && distance !== null) {
      await this.prisma.$transaction(async (tx) => {
        if (activeBreak) {
          const dur = Math.max(0, Math.round((now.getTime() - activeBreak.startedAt.getTime()) / 60_000));
          await tx.attendanceBreak.update({
            where: { id: activeBreak.id },
            data: { endedAt: now, durationMins: dur, isActive: false },
          });
        }
        const grossMins = Math.max(
          0,
          Math.round((now.getTime() - session.checkInAt!.getTime()) / 60_000),
        );
        await tx.attendanceSession.update({
          where: { id: session.id },
          data: {
            state: AttendanceState.CHECKED_OUT,
            checkOutAt: now,
            grossPresenceMins: grossMins,
            productiveMins: Math.max(session.productiveMins, session.requiredProductiveMins),
            deficitMins: 0,
            overtimeMins: 0,
          },
        });
        await tx.attendanceEvent.create({
          data: {
            sessionId: session.id,
            fromState: session.state,
            toState: AttendanceState.CHECKED_OUT,
            eventType: 'OWNER_EARLY_RELEASE_AUTO_CHECKOUT',
            source: 'SYSTEM',
            actorId: user.id,
            metadata: { date: '2027-01-02', distance },
          },
        });
      });

      return { status: 'NOT_WORKING', autoBreakActive: false, distance };
    }

    // Case 1: GPS turned OFF (or left office radius) while actively WORKING -> start AUTO_DISCONNECT break
    if (!isInsideOffice && session.state === AttendanceState.WORKING && !activeBreak) {
      const reason = !dto.locationEnabled
        ? 'GPS location turned off during shift'
        : `Outside office GPS radius (${distance}m away)`;

      await this.prisma.$transaction(async (tx) => {
        await tx.attendanceBreak.create({
          data: {
            sessionId: session.id,
            employeeId: user.employeeId!,
            type: BreakType.AUTO_DISCONNECT,
            source: 'NETWORK_DISCONNECT',
            startedAt: now,
            reason,
            isActive: true,
          },
        });
        await tx.attendanceSession.update({
          where: { id: session.id },
          data: { state: AttendanceState.ON_BREAK },
        });
        await tx.attendanceEvent.create({
          data: {
            sessionId: session.id,
            fromState: AttendanceState.WORKING,
            toState: AttendanceState.ON_BREAK,
            eventType: 'GPS_OFF_AUTO_BREAK_STARTED',
            source: 'SYSTEM',
            actorId: user.id,
            metadata: { reason, distance },
          },
        });
      });

      return { status: 'AUTO_BREAK_STARTED', autoBreakActive: true, reason, distance };
    }

    // Case 2: GPS turned back ON inside office while on AUTO_DISCONNECT break -> end break & apply >8m deduction
    if (isInsideOffice && activeBreak && activeBreak.type === BreakType.AUTO_DISCONNECT) {
      const durationMins = Math.max(0, Math.round((now.getTime() - activeBreak.startedAt.getTime()) / 60_000));
      const excessMins = Math.max(0, durationMins - 8);

      await this.prisma.$transaction(async (tx) => {
        await tx.attendanceBreak.update({
          where: { id: activeBreak.id },
          data: { endedAt: now, durationMins, isActive: false },
        });
        await tx.attendanceSession.update({
          where: { id: session.id },
          data: {
            state: AttendanceState.WORKING,
            ...(excessMins > 0 ? { deficitMins: { increment: excessMins } } : {}),
          },
        });
        await tx.attendanceEvent.create({
          data: {
            sessionId: session.id,
            fromState: AttendanceState.ON_BREAK,
            toState: AttendanceState.WORKING,
            eventType: 'GPS_RESTORED_AUTO_BREAK_ENDED',
            source: 'SYSTEM',
            actorId: user.id,
            metadata: { durationMins, excessMins, salaryDeductionTriggered: excessMins > 0 },
          },
        });
        if (excessMins > 0) {
          await this.audit.log(
            {
              actorId: user.id,
              actorEmail: user.email,
              action: 'GPS_BREAK_DEDUCTION_FLAGGED',
              module: 'attendance',
              entityType: 'AttendanceBreak',
              entityId: activeBreak.id,
              afterData: { durationMins, excessMins },
              reason: `GPS off / outside office for ${durationMins}m (exceeded 8m limit by ${excessMins}m).`,
            },
            tx,
          );
        }
      });

      return {
        status: 'AUTO_BREAK_ENDED',
        autoBreakActive: false,
        durationMins,
        excessMins,
        salaryDeductionTriggered: excessMins > 0,
      };
    }

    const currentRadius = office?.geofenceRadiusMeters || 25;
    return {
      status: isInsideOffice ? 'LOCATION_OK' : 'STILL_OUTSIDE',
      autoBreakActive: Boolean(activeBreak && activeBreak.type === BreakType.AUTO_DISCONNECT),
      distance,
      reason:
        activeBreak?.type === BreakType.AUTO_DISCONNECT
          ? activeBreak.reason ||
            (distance !== null ? `Outside office GPS radius (${distance}m away, allowed ${currentRadius}m)` : undefined)
          : undefined,
    };
  }

  private isIpAllowedForOffice(clientIp: string, networks: Array<{ allowedPublicIps: string[] }>): boolean {
    if (!networks.length) return false;
    const allowed = networks.flatMap((n) => n.allowedPublicIps).filter(Boolean);
    if (!allowed.length) return false;
    const normalized = clientIp.replace(/^::ffff:/, '');
    return allowed.includes(normalized);
  }
}

import { Controller, ForbiddenException, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, AttendanceState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';
import { toWorkDate } from '../attendance/attendance.service';

function isHrOrSuperAdmin(user: AuthenticatedUser): boolean {
  if (user.isSuperAdmin) return true;
  return user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code));
}

function getTeamLeaderEmployeeWhere(user: AuthenticatedUser): Record<string, unknown> | null {
  if (user.isSuperAdmin) return null;
  const hasHigherRole = user.roles.some((r) =>
    ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER', 'DEPARTMENT_HEAD', 'PAYROLL_MANAGER'].includes(r.code),
  );
  if (hasHigherRole) return null;
  const isTl = user.roles.some((r) => r.code === 'TEAM_LEADER');
  if (!isTl) return null;
  return user.teamId ? { teamId: user.teamId } : { id: user.employeeId || '__none__' };
}

@ApiTags('Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('overview')
  @RequirePermissions('dashboard.read')
  async overview(@CurrentUser() user: AuthenticatedUser) {
    const today = toWorkDate(new Date());
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));
    const canViewHrAlerts = isHrOrSuperAdmin(user);
    const tlWhere = getTeamLeaderEmployeeWhere(user);

    const [
      totalEmployees,
      activeEmployees,
      todaySessions,
      pendingWfh,
      pendingLeaves,
      pendingPayroll,
      departments,
      activeBreaks,
      latestPayroll,
      monthlyGraceSessions,
    ] = await Promise.all([
      this.prisma.employee.count({ where: { deletedAt: null, ...(tlWhere ?? {}) } }),
      this.prisma.employee.count({ where: { deletedAt: null, status: { in: ['ACTIVE', 'PROBATION'] }, ...(tlWhere ?? {}) } }),
      this.prisma.attendanceSession.findMany({ where: { workDate: today, ...(tlWhere ? { employee: tlWhere } : {}) } }),
      this.prisma.wFHApplication.count({ where: { status: ApprovalStatus.PENDING, ...(tlWhere ? { employee: tlWhere } : {}) } }),
      this.prisma.leaveApplication.count({ where: { status: ApprovalStatus.PENDING, ...(tlWhere ? { employee: tlWhere } : {}) } }),
      this.prisma.payrollRun.count({ where: { status: { in: ['PREVIEW', 'PENDING_APPROVAL'] } } }),
      this.prisma.department.count({ where: { deletedAt: null, isActive: true } }),
      this.prisma.attendanceBreak.count({ where: { isActive: true, ...(tlWhere ? { employee: tlWhere } : {}) } }),
      this.prisma.payrollRun.findFirst({ orderBy: { createdAt: 'desc' } }),
      canViewHrAlerts
        ? this.prisma.attendanceSession.findMany({
            where: {
              usedRelaxation: true,
              workDate: { gte: monthStart, lt: monthEnd },
            },
            select: { employeeId: true },
          })
        : Promise.resolve([]),
    ]);

    const graceByEmployee = new Map<string, number>();
    for (const s of monthlyGraceSessions) {
      graceByEmployee.set(s.employeeId, (graceByEmployee.get(s.employeeId) || 0) + 1);
    }
    const lateGraceAlertsCount = Array.from(graceByEmployee.values()).filter((c) => c > 2).length;

    const countByState = (states: AttendanceState[]) =>
      todaySessions.filter((s) => states.includes(s.state)).length;

    return {
      date: today.toISOString(),
      totalEmployees,
      activeEmployees,
      departments,
      present: countByState([
        AttendanceState.WORKING,
        AttendanceState.WFH,
        AttendanceState.ON_BREAK,
        AttendanceState.ON_LUNCH,
        AttendanceState.CHECKED_OUT,
      ]),
      absent: Math.max(0, activeEmployees - todaySessions.length),
      onBreak: countByState([AttendanceState.ON_BREAK]),
      onLunch: countByState([AttendanceState.ON_LUNCH]),
      activeBreaks,
      wfhActive: countByState([AttendanceState.WFH]),
      networkIssues: countByState([AttendanceState.NETWORK_UNKNOWN, AttendanceState.PENDING_DISCONNECT]),
      totalDeficitMins: todaySessions.reduce((s, a) => s + a.deficitMins, 0),
      pendingWfhApprovals: pendingWfh,
      pendingLeaveApprovals: pendingLeaves,
      pendingPayrollApprovals: pendingPayroll,
      lateGraceAlertsCount,
    };
  }

  @Get('details')
  @RequirePermissions('dashboard.read')
  async details(@CurrentUser() user: AuthenticatedUser, @Query('type') type: string) {
    const today = toWorkDate(new Date());
    const tlWhere = getTeamLeaderEmployeeWhere(user);

    if (type === 'lateGrace') {
      if (!isHrOrSuperAdmin(user)) {
        throw new ForbiddenException('Only HR and Super Admin can view late grace alert records.');
      }
      const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
      const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));
      const monthLabel = today.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

      const sessions = await this.prisma.attendanceSession.findMany({
        where: {
          usedRelaxation: true,
          workDate: { gte: monthStart, lt: monthEnd },
        },
        orderBy: { workDate: 'asc' },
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

      const grouped = new Map<
        string,
        {
          id: string;
          code: string;
          name: string;
          department: string;
          count: number;
          totalLateMins: number;
          dates: Array<{ date: string; mins: number }>;
        }
      >();

      for (const s of sessions) {
        const entry = grouped.get(s.employee.id) ?? {
          id: s.employee.id,
          code: s.employee.employeeCode,
          name: s.employee.fullName,
          department: s.employee.department?.name || 'Unassigned',
          count: 0,
          totalLateMins: 0,
          dates: [],
        };
        entry.count += 1;
        entry.totalLateMins += s.lateArrivalMins;
        entry.dates.push({ date: s.workDate.toISOString().slice(0, 10), mins: s.lateArrivalMins });
        grouped.set(s.employee.id, entry);
      }

      const sorted = Array.from(grouped.values()).sort((a, b) => b.count - a.count || b.totalLateMins - a.totalLateMins);

      return {
        type,
        title: `Late Grace Time Report — ${monthLabel} (Alert at >2x)`,
        rows: sorted.map((e) => ({
          id: e.id,
          code: e.code,
          name: e.name,
          department: e.department,
          badge: e.count > 2 ? `ALERT (${e.count}x)` : `${e.count}x`,
          extra: `Total ${e.totalLateMins}m late • Dates: ${e.dates.map((d) => `${d.date} (${d.mins}m)`).join(', ')}`,
          count: e.count,
          totalLateMins: e.totalLateMins,
          exceeded: e.count > 2,
          dates: e.dates,
        })),
      };
    }

    if (type === 'onBreak') {
      const canViewNames = isHrOrSuperAdmin(user);
      const items = await this.prisma.attendanceBreak.findMany({
        where: { isActive: true },
        orderBy: { startedAt: 'asc' },
        include: {
          employee: {
            select: {
              employeeCode: true,
              fullName: true,
              department: { select: { name: true } },
            },
          },
        },
      });
      if (!canViewNames) {
        return {
          type,
          title: `${items.length} Employee(s) Currently On Break / Lunch (names visible to HR & Super Admin only)`,
          activeCount: items.length,
          rows: [],
        };
      }
      return {
        type,
        title: 'Employees Currently On Break / Lunch',
        activeCount: items.length,
        rows: items.map((b) => ({
          id: b.id,
          code: b.employee.employeeCode,
          name: b.employee.fullName,
          department: b.employee.department?.name || 'Unassigned',
          badge: b.type,
          extra: `Started ${new Date(b.startedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })} (${Math.max(0, Math.round((Date.now() - b.startedAt.getTime()) / 60_000))}m elapsed)${b.reason ? ` • ${b.reason}` : ''}`,
        })),
      };
    }

    if (type === 'present' || type === 'wfh' || type === 'networkIssues' || type === 'deficit') {
      const where: Record<string, unknown> = { workDate: today, ...(tlWhere ? { employee: tlWhere } : {}) };
      if (type === 'present') {
        where.state = {
          in: [
            AttendanceState.WORKING,
            AttendanceState.WFH,
            AttendanceState.ON_BREAK,
            AttendanceState.ON_LUNCH,
            AttendanceState.CHECKED_OUT,
          ],
        };
      } else if (type === 'wfh') {
        where.state = AttendanceState.WFH;
      } else if (type === 'networkIssues') {
        where.state = { in: [AttendanceState.NETWORK_UNKNOWN, AttendanceState.PENDING_DISCONNECT] };
      } else if (type === 'deficit') {
        where.deficitMins = { gt: 0 };
      }

      const sessions = await this.prisma.attendanceSession.findMany({
        where,
        orderBy: { checkInAt: 'desc' },
        include: {
          employee: {
            select: {
              employeeCode: true,
              fullName: true,
              department: { select: { name: true } },
            },
          },
          breaks: {
            where: { isActive: false },
            orderBy: { startedAt: 'asc' },
            select: { type: true, startedAt: true, endedAt: true, durationMins: true },
          },
        },
      });

      const titleMap: Record<string, string> = {
        present: 'Employees Present Today',
        wfh: 'Employees Working From Home Today',
        networkIssues: 'Employees With Location / Network Issues',
        deficit: 'Employees With Attendance Deficit Today',
      };

      const fmtIst = (d?: Date | null) =>
        d
          ? new Date(d).toLocaleTimeString('en-IN', {
              timeZone: 'Asia/Kolkata',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '—';

      const breakLimits: Record<string, number> = {
        SHORT_BREAK_1: 15,
        SHORT_BREAK_2: 15,
        LUNCH: 45,
        MISCELLANEOUS: 8,
        AUTO_DISCONNECT: 8,
      };

      return {
        type,
        title: titleMap[type] || 'Attendance Details',
        rows: sessions.map((s) => {
          let extra = s.checkInAt ? `Checked in ${fmtIst(s.checkInAt)}` : '—';
          if (type === 'deficit') {
            const overrunParts = s.breaks
              .filter((b) => breakLimits[b.type] !== undefined && (b.durationMins ?? 0) > breakLimits[b.type])
              .map(
                (b) =>
                  `${b.type} ${fmtIst(b.startedAt)}–${fmtIst(b.endedAt)} (+${(b.durationMins ?? 0) - breakLimits[b.type]}m)`,
              );
            extra = `${s.workDate.toISOString().slice(0, 10)} • Total: ${s.deficitMins}m${
              overrunParts.length > 0 ? ` • ${overrunParts.join(', ')}` : ` • Shift ${fmtIst(s.checkInAt)}–${fmtIst(s.checkOutAt)}`
            }`;
          }
          return {
            id: s.id,
            code: s.employee.employeeCode,
            name: s.employee.fullName,
            department: s.employee.department?.name || 'Unassigned',
            badge: s.isHalfDay ? 'HALF DAY' : s.state,
            extra,
          };
        }),
      };
    }

    if (type === 'absent') {
      const checkedInIds = (
        await this.prisma.attendanceSession.findMany({
          where: { workDate: today },
          select: { employeeId: true },
        })
      ).map((s) => s.employeeId);

      const absentees = await this.prisma.employee.findMany({
        where: {
          deletedAt: null,
          status: { in: ['ACTIVE', 'PROBATION'] },
          ...(tlWhere ?? {}),
          ...(checkedInIds.length ? { id: { notIn: checkedInIds } } : {}),
        },
        orderBy: { employeeCode: 'asc' },
        include: { department: { select: { name: true } } },
      });

      return {
        type,
        title: 'Employees Absent / Not Checked In Today',
        rows: absentees.map((e) => ({
          id: e.id,
          code: e.employeeCode,
          name: e.fullName,
          department: e.department?.name || 'Unassigned',
          badge: 'NOT CHECKED IN',
          extra: e.officialEmail,
        })),
      };
    }

    // total or active employees
    const employees = await this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        ...(tlWhere ?? {}),
        ...(type === 'active' ? { status: { in: ['ACTIVE', 'PROBATION'] } } : {}),
      },
      orderBy: { employeeCode: 'asc' },
      include: { department: { select: { name: true } } },
    });

    return {
      type,
      title: type === 'active' ? 'Active Employees' : 'All Employees',
      rows: employees.map((e) => ({
        id: e.id,
        code: e.employeeCode,
        name: e.fullName,
        department: e.department?.name || 'Unassigned',
        badge: e.status,
        extra: e.designation || e.officialEmail,
      })),
    };
  }
}

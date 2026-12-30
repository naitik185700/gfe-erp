import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, AttendanceState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { RequirePermissions } from '../rbac/permissions.decorator';
import { toWorkDate } from '../attendance/attendance.service';

@ApiTags('Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('overview')
  @RequirePermissions('dashboard.read')
  async overview() {
    const today = toWorkDate(new Date());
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
    ] = await Promise.all([
      this.prisma.employee.count({ where: { deletedAt: null } }),
      this.prisma.employee.count({ where: { deletedAt: null, status: { in: ['ACTIVE', 'PROBATION'] } } }),
      this.prisma.attendanceSession.findMany({ where: { workDate: today } }),
      this.prisma.wFHApplication.count({ where: { status: ApprovalStatus.PENDING } }),
      this.prisma.leaveApplication.count({ where: { status: ApprovalStatus.PENDING } }),
      this.prisma.payrollRun.count({ where: { status: { in: ['PREVIEW', 'PENDING_APPROVAL'] } } }),
      this.prisma.department.count({ where: { deletedAt: null, isActive: true } }),
      this.prisma.attendanceBreak.count({ where: { isActive: true } }),
      this.prisma.payrollRun.findFirst({ orderBy: { createdAt: 'desc' } }),
    ]);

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
      monthlySalaryLiability: latestPayroll?.totalNet?.toString() ?? '0.00',
    };
  }

  @Get('details')
  @RequirePermissions('dashboard.read')
  async details(@Query('type') type: string) {
    const today = toWorkDate(new Date());

    if (type === 'onBreak') {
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
      return {
        type,
        title: 'Employees Currently On Break / Lunch',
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
      const where: Record<string, unknown> = { workDate: today };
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
        },
      });

      const titleMap: Record<string, string> = {
        present: 'Employees Present Today',
        wfh: 'Employees Working From Home Today',
        networkIssues: 'Employees With Location / Network Issues',
        deficit: 'Employees With Attendance Deficit Today',
      };

      return {
        type,
        title: titleMap[type] || 'Attendance Details',
        rows: sessions.map((s) => ({
          id: s.id,
          code: s.employee.employeeCode,
          name: s.employee.fullName,
          department: s.employee.department?.name || 'Unassigned',
          badge: s.isHalfDay ? 'HALF DAY' : s.state,
          extra:
            type === 'deficit'
              ? `Deficit: ${s.deficitMins}m`
              : s.checkInAt
                ? `Checked in ${new Date(s.checkInAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}`
                : '—',
        })),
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

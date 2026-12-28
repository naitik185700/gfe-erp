import { Controller, Get, UseGuards } from '@nestjs/common';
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
}

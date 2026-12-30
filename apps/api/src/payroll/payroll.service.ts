import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PayrollStatus } from '@prisma/client';
import Decimal from 'decimal.js';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../common/storage.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';

/**
 * Decimal-safe Indian payroll calculation helper.
 * NEVER uses floating-point arithmetic for salary/deduction/net amounts.
 */
export function computeEmployeePayroll(params: {
  monthlyGross: Decimal.Value;
  basicSalary: Decimal.Value;
  hra: Decimal.Value;
  allowances: Decimal.Value;
  scheduledWorkingDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  totalDeficitMins: number;
  approvedOvertimeMins: number;
  requiredDailyMins: number;
  overtimeMultiplier: Decimal.Value;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  deductDeficit: boolean;
  bonusAmount?: Decimal.Value;
  otherDeductions?: Decimal.Value;
}) {
  const gross = new Decimal(params.monthlyGross);
  const basic = new Decimal(params.basicSalary);
  const hra = new Decimal(params.hra);
  const allowances = new Decimal(params.allowances);
  const bonus = new Decimal(params.bonusAmount ?? 0);
  const otherDed = new Decimal(params.otherDeductions ?? 0);
  const workingDays = new Decimal(Math.max(1, params.scheduledWorkingDays));
  const unpaidDays = new Decimal(params.unpaidLeaveDays);
  const payableDays = Decimal.max(0, workingDays.minus(unpaidDays));

  const perDayAmount = gross.div(workingDays);
  const perMinuteAmount = perDayAmount.div(Math.max(1, params.requiredDailyMins));

  const unpaidLeaveDeduction = perDayAmount.mul(unpaidDays).toDecimalPlaces(2);
  const deficitDeduction = params.deductDeficit
    ? perMinuteAmount.mul(params.totalDeficitMins).toDecimalPlaces(2)
    : new Decimal(0);

  const overtimeAmount = perMinuteAmount
    .mul(params.approvedOvertimeMins)
    .mul(params.overtimeMultiplier)
    .toDecimalPlaces(2);

  // Indian statutory defaults (configurable via employee salary flags)
  const pfDeduction = params.pfApplicable ? basic.mul(0.12).toDecimalPlaces(2) : new Decimal(0);
  const esiDeduction =
    params.esiApplicable && gross.lte(21000) ? gross.mul(0.0075).toDecimalPlaces(2) : new Decimal(0);
  const ptDeduction = params.ptApplicable ? new Decimal(200) : new Decimal(0);

  const grossEarnings = basic.plus(hra).plus(allowances).plus(bonus).plus(overtimeAmount).toDecimalPlaces(2);
  const totalDeductions = pfDeduction
    .plus(esiDeduction)
    .plus(ptDeduction)
    .plus(unpaidLeaveDeduction)
    .plus(deficitDeduction)
    .plus(otherDed)
    .toDecimalPlaces(2);

  const netPayable = Decimal.max(0, grossEarnings.minus(totalDeductions)).toDecimalPlaces(2);

  return {
    payableDays: payableDays.toDecimalPlaces(2).toString(),
    basicAmount: basic.toDecimalPlaces(2).toString(),
    hraAmount: hra.toDecimalPlaces(2).toString(),
    allowanceAmount: allowances.toDecimalPlaces(2).toString(),
    bonusAmount: bonus.toDecimalPlaces(2).toString(),
    overtimeAmount: overtimeAmount.toString(),
    grossEarnings: grossEarnings.toString(),
    pfDeduction: pfDeduction.toString(),
    esiDeduction: esiDeduction.toString(),
    ptDeduction: ptDeduction.toString(),
    unpaidLeaveDeduction: unpaidLeaveDeduction.toString(),
    deficitDeduction: deficitDeduction.toString(),
    otherDeductions: otherDed.toDecimalPlaces(2).toString(),
    totalDeductions: totalDeductions.toString(),
    netPayable: netPayable.toString(),
  };
}

@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async setEmployeeSalary(
    actor: AuthenticatedUser,
    dto: {
      employeeId: string;
      monthlyGross: number;
      basicSalary?: number;
      hra?: number;
      allowances?: number;
      pfApplicable?: boolean;
      esiApplicable?: boolean;
      ptApplicable?: boolean;
      effectiveFrom: string;
    },
  ) {
    const gross = new Decimal(dto.monthlyGross);
    const basic = dto.basicSalary !== undefined ? new Decimal(dto.basicSalary) : gross.mul(0.5).toDecimalPlaces(2);
    const hra = dto.hra !== undefined ? new Decimal(dto.hra) : gross.mul(0.2).toDecimalPlaces(2);
    const allowances =
      dto.allowances !== undefined
        ? new Decimal(dto.allowances)
        : Decimal.max(0, gross.minus(basic).minus(hra)).toDecimalPlaces(2);

    const salary = await this.prisma.$transaction(async (tx) => {
      await tx.employeeSalary.updateMany({
        where: { employeeId: dto.employeeId, isCurrent: true },
        data: { isCurrent: false, effectiveTo: new Date(dto.effectiveFrom) },
      });
      const created = await tx.employeeSalary.create({
        data: {
          employeeId: dto.employeeId,
          monthlyGross: gross.toString(),
          basicSalary: basic.toString(),
          hra: hra.toString(),
          allowances: allowances.toString(),
          pfApplicable: dto.pfApplicable ?? false,
          esiApplicable: dto.esiApplicable ?? false,
          ptApplicable: dto.ptApplicable ?? true,
          effectiveFrom: new Date(dto.effectiveFrom),
          isCurrent: true,
          createdById: actor.id,
        },
      });
      await this.audit.log(
        {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'EMPLOYEE_SALARY_CONFIGURED',
          module: 'payroll',
          entityType: 'EmployeeSalary',
          entityId: created.id,
          afterData: { employeeId: dto.employeeId, monthlyGross: gross.toString() },
        },
        tx,
      );
      return created;
    });

    return salary;
  }

  async runPayroll(actor: AuthenticatedUser, dto: { year: number; month: number; notes?: string }) {
    if (dto.month < 1 || dto.month > 12) throw new BadRequestException('Invalid payroll month');

    const startDate = new Date(Date.UTC(dto.year, dto.month - 1, 1));
    const endDate = new Date(Date.UTC(dto.year, dto.month, 0));
    const totalDays = endDate.getUTCDate();
    const workingDays = Math.max(1, totalDays - 4); // Approximate Sundays; customizable via period

    const period = await this.prisma.payrollPeriod.upsert({
      where: { year_month: { year: dto.year, month: dto.month } },
      update: {},
      create: { year: dto.year, month: dto.month, startDate, endDate, totalDays, workingDays },
    });

    if (period.status === 'LOCKED' || period.status === 'CLOSED') {
      throw new ConflictException('Payroll period is locked and cannot be recalculated');
    }

    const activePolicy = await this.prisma.attendancePolicyVersion.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });

    const employees = await this.prisma.employee.findMany({
      where: { status: { in: ['ACTIVE', 'PROBATION', 'NOTICE_PERIOD'] }, deletedAt: null },
      include: {
        salaries: { where: { isCurrent: true }, take: 1 },
        attendanceSessions: {
          where: { workDate: { gte: startDate, lte: endDate } },
        },
        leaveApplications: {
          where: {
            status: 'APPROVED',
            startDate: { lte: endDate },
            endDate: { gte: startDate },
          },
          include: { leaveType: true },
        },
      },
    });

    const run = await this.prisma.$transaction(async (tx) => {
      const createdRun = await tx.payrollRun.create({
        data: {
          periodId: period.id,
          policyVersionId: activePolicy?.id ?? null,
          status: PayrollStatus.PREVIEW,
          notes: dto.notes ?? null,
          createdById: actor.id,
        },
      });

      let sumGross = new Decimal(0);
      let sumDeductions = new Decimal(0);
      let sumNet = new Decimal(0);
      let count = 0;

      for (const emp of employees) {
        const salary = emp.salaries[0];
        if (!salary) continue;

        const requiredMins = emp.attendanceSessions.reduce((s, a) => s + a.requiredProductiveMins, 0);
        const actualProductiveMins = emp.attendanceSessions.reduce((s, a) => s + a.productiveMins, 0);
        const totalBreakMins = emp.attendanceSessions.reduce(
          (s, a) => s + a.totalBreakMins + a.totalLunchMins,
          0,
        );
        const totalDeficitMins = emp.attendanceSessions.reduce((s, a) => s + a.deficitMins, 0);
        const approvedOvertimeMins = emp.attendanceSessions.reduce((s, a) => s + a.overtimeMins, 0);
        // Extra time worked on or after the 20th of the month automatically recovers/offsets deficit minutes
        const post20thOvertimeMins = emp.attendanceSessions
          .filter((a) => a.workDate.getUTCDate() >= 20)
          .reduce((s, a) => s + a.overtimeMins, 0);
        const recoveredDeficitMins = Math.min(totalDeficitMins, post20thOvertimeMins);
        const remainingDeficitMins = Math.max(0, totalDeficitMins - recoveredDeficitMins);

        const paidLeaveDays = emp.leaveApplications
          .filter((l) => l.leaveType.isPaid)
          .reduce((s, l) => s + Number(l.totalDays), 0);
        const unpaidLeaveDays = emp.leaveApplications
          .filter((l) => !l.leaveType.isPaid)
          .reduce((s, l) => s + Number(l.totalDays), 0);

        const exemptEmails = (process.env.EXEMPT_USER_EMAILS || '')
          .split(',')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean);
        const isExemptEmployee =
          emp.officialEmail.toLowerCase() === (process.env.SEED_SUPER_ADMIN_EMAIL || '').toLowerCase() ||
          exemptEmails.includes(emp.officialEmail.toLowerCase());

        const calc = computeEmployeePayroll({
          monthlyGross: salary.monthlyGross.toString(),
          basicSalary: salary.basicSalary.toString(),
          hra: salary.hra.toString(),
          allowances: salary.allowances.toString(),
          scheduledWorkingDays: period.workingDays,
          paidLeaveDays,
          unpaidLeaveDays,
          totalDeficitMins: remainingDeficitMins,
          approvedOvertimeMins,
          requiredDailyMins: activePolicy?.requiredProductiveMins ?? 375,
          overtimeMultiplier: activePolicy?.overtimeMultiplier.toString() ?? '1.50',
          pfApplicable: salary.pfApplicable,
          esiApplicable: salary.esiApplicable,
          ptApplicable: salary.ptApplicable,
          deductDeficit: !isExemptEmployee && remainingDeficitMins > 0,
        });

        await tx.payrollEntry.create({
          data: {
            payrollRunId: createdRun.id,
            employeeId: emp.id,
            periodYear: dto.year,
            periodMonth: dto.month,
            monthlyGrossSnapshot: salary.monthlyGross.toString(),
            scheduledWorkingDays: period.workingDays,
            payableDays: calc.payableDays,
            paidLeaveDays: paidLeaveDays.toFixed(2),
            unpaidLeaveDays: unpaidLeaveDays.toFixed(2),
            requiredMins,
            actualProductiveMins,
            totalBreakMins,
            totalDeficitMins: remainingDeficitMins,
            approvedOvertimeMins,
            basicAmount: calc.basicAmount,
            hraAmount: calc.hraAmount,
            allowanceAmount: calc.allowanceAmount,
            bonusAmount: calc.bonusAmount,
            overtimeAmount: calc.overtimeAmount,
            grossEarnings: calc.grossEarnings,
            pfDeduction: calc.pfDeduction,
            esiDeduction: calc.esiDeduction,
            ptDeduction: calc.ptDeduction,
            unpaidLeaveDeduction: calc.unpaidLeaveDeduction,
            deficitDeduction: calc.deficitDeduction,
            otherDeductions: calc.otherDeductions,
            totalDeductions: calc.totalDeductions,
            netPayable: calc.netPayable,
            breakdown: {
              ...calc,
              rawDeficitMins: totalDeficitMins,
              post20thOvertimeMins,
              recoveredDeficitMins,
              remainingDeficitMins,
            },
            status: PayrollStatus.PREVIEW,
          },
        });

        sumGross = sumGross.plus(calc.grossEarnings);
        sumDeductions = sumDeductions.plus(calc.totalDeductions);
        sumNet = sumNet.plus(calc.netPayable);
        count++;
      }

      const finalized = await tx.payrollRun.update({
        where: { id: createdRun.id },
        data: {
          totalGross: sumGross.toDecimalPlaces(2).toString(),
          totalDeductions: sumDeductions.toDecimalPlaces(2).toString(),
          totalNet: sumNet.toDecimalPlaces(2).toString(),
          employeeCount: count,
        },
        include: { entries: { include: { employee: { select: { employeeCode: true, fullName: true } } } } },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'PAYROLL_RUN_CREATED',
          module: 'payroll',
          entityType: 'PayrollRun',
          entityId: finalized.id,
          afterData: { year: dto.year, month: dto.month, totalNet: finalized.totalNet.toString(), count },
        },
        tx,
      );

      return finalized;
    });

    return run;
  }

  async approveAndLockRun(actor: AuthenticatedUser, runId: string) {
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
      include: { entries: { include: { employee: true } } },
    });
    if (!run) throw new NotFoundException('Payroll run not found');
    if (run.status === PayrollStatus.LOCKED || run.status === PayrollStatus.PAID) {
      throw new ConflictException('Payroll run is already locked');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const r = await tx.payrollRun.update({
        where: { id: runId },
        data: {
          status: PayrollStatus.LOCKED,
          approvedById: actor.id,
          approvedAt: new Date(),
          lockedAt: new Date(),
        },
      });
      await tx.payrollEntry.updateMany({
        where: { payrollRunId: runId },
        data: { status: PayrollStatus.LOCKED },
      });
      await tx.payrollPeriod.update({
        where: { id: run.periodId },
        data: { status: 'LOCKED' },
      });

      for (const entry of run.entries) {
        const payslipNumber = `GFE-PS-${entry.periodYear}${String(entry.periodMonth).padStart(2, '0')}-${entry.employee.employeeCode}`;
        await tx.payslip.upsert({
          where: { entryId: entry.id },
          update: {},
          create: {
            payslipNumber,
            entryId: entry.id,
            employeeId: entry.employeeId,
            periodYear: entry.periodYear,
            periodMonth: entry.periodMonth,
            netPayable: entry.netPayable,
            paymentStatus: 'UNPAID',
          },
        });
      }

      await this.audit.log(
        {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'PAYROLL_LOCKED_AND_PAYSLIPS_GENERATED',
          module: 'payroll',
          entityType: 'PayrollRun',
          entityId: runId,
        },
        tx,
      );

      return r;
    });

    return updated;
  }

  async listRuns() {
    const runs = await this.prisma.payrollRun.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        period: true,
        _count: { select: { entries: true } },
        entries: { select: { totalDeficitMins: true } },
      },
    });
    return runs.map(({ entries, totalDeductions: _hiddenDeductions, ...rest }) => ({
      ...rest,
      totalDeficitMins: entries.reduce((sum, e) => sum + e.totalDeficitMins, 0),
    }));
  }

  async listPayslips(user: AuthenticatedUser) {
    const canReadAll =
      user.isSuperAdmin ||
      Boolean(user.permissions['payslips.read_all']?.scopes.length) ||
      user.roles.some((r) => ['SUPER_ADMIN', 'HR_MANAGER', 'PAYROLL_MANAGER'].includes(r.code));
    if (!canReadAll) {
      throw new ForbiddenException('Salary, deductions, and payslips are strictly restricted to HR & Super Admin.');
    }
    const rows = await this.prisma.payslip.findMany({
      orderBy: [{ periodYear: 'desc' }, { periodMonth: 'desc' }],
      include: {
        employee: {
          select: {
            employeeCode: true,
            fullName: true,
            designation: true,
            department: { select: { name: true } },
          },
        },
        entry: {
          select: {
            bonusAmount: true,
            overtimeAmount: true,
            grossEarnings: true,
            totalDeficitMins: true,
            totalBreakMins: true,
            approvedOvertimeMins: true,
            unpaidLeaveDays: true,
            breakdown: true,
          },
        },
      },
    });
    return rows.map((p) => {
      const b = (p.entry?.breakdown as Record<string, unknown> | null) ?? {};
      return {
        ...p,
        entry: {
          bonusAmount: p.entry.bonusAmount.toString(),
          overtimeAmount: p.entry.overtimeAmount.toString(),
          grossEarnings: p.entry.grossEarnings.toString(),
          totalDeficitMins: p.entry.totalDeficitMins,
          totalBreakMins: p.entry.totalBreakMins,
          approvedOvertimeMins: p.entry.approvedOvertimeMins,
          unpaidLeaveDays: p.entry.unpaidLeaveDays.toString(),
          rawDeficitMins: Number(b.rawDeficitMins ?? p.entry.totalDeficitMins),
          recoveredDeficitMins: Number(b.recoveredDeficitMins ?? 0),
          remainingDeficitMins: Number(b.remainingDeficitMins ?? p.entry.totalDeficitMins),
        },
      };
    });
  }

  async generatePayslipPdfBuffer(user: AuthenticatedUser, payslipId: string): Promise<{ filename: string; buffer: Buffer }> {
    const payslip = await this.prisma.payslip.findUnique({
      where: { id: payslipId },
      include: {
        employee: { include: { department: true } },
        entry: true,
      },
    });
    if (!payslip) throw new NotFoundException('Payslip not found');

    const canReadAll =
      user.isSuperAdmin ||
      Boolean(user.permissions['payslips.read_all']?.scopes.length) ||
      user.roles.some((r) => ['SUPER_ADMIN', 'HR_MANAGER', 'PAYROLL_MANAGER'].includes(r.code));
    if (!canReadAll) {
      throw new ForbiddenException('Salary, deductions, and payslips are strictly restricted to HR & Super Admin.');
    }

    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));

    const done = new Promise<Buffer>((resolve) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
    });

    doc.fontSize(20).fillColor('#0f172a').text('GUARDIAN FINANCIAL EXPERTS', { align: 'center' });
    doc.fontSize(10).fillColor('#475569').text('Enterprise Payslip — Confidential', { align: 'center' });
    doc.moveDown(1.5);

    doc.fontSize(11).fillColor('#0f172a');
    doc.text(`Payslip No: ${payslip.payslipNumber}`);
    doc.text(`Period: ${payslip.periodYear}-${String(payslip.periodMonth).padStart(2, '0')}`);
    doc.text(`Employee: ${payslip.employee.fullName} (${payslip.employee.employeeCode})`);
    doc.text(`Department: ${payslip.employee.department?.name || 'N/A'} | Designation: ${payslip.employee.designation || 'N/A'}`);
    doc.text(`Payable Days: ${payslip.entry.payableDays} / ${payslip.entry.scheduledWorkingDays}`);
    doc.moveDown();

    doc.fontSize(12).text('Earnings', { underline: true });
    doc.fontSize(10);
    doc.text(`Basic Salary: INR ${payslip.entry.basicAmount}`);
    doc.text(`HRA: INR ${payslip.entry.hraAmount}`);
    doc.text(`Allowances: INR ${payslip.entry.allowanceAmount}`);
    doc.text(`Overtime: INR ${payslip.entry.overtimeAmount}`);
    doc.text(`Gross Earnings: INR ${payslip.entry.grossEarnings}`);
    doc.moveDown();

    const b = (payslip.entry.breakdown as Record<string, unknown> | null) ?? {};
    const rawMins = Number(b.rawDeficitMins ?? payslip.entry.totalDeficitMins);
    const recoveredMins = Number(b.recoveredDeficitMins ?? 0);
    const remainingMins = Number(b.remainingDeficitMins ?? payslip.entry.totalDeficitMins);

    doc.fontSize(12).text('Deduction Time Summary (Minutes Only)', { underline: true });
    doc.fontSize(10);
    doc.text(`Total Breached Time: ${rawMins} mins`);
    doc.text(`Completed via Extra Time (Post-20th): ${recoveredMins} mins`);
    doc.text(`Remaining Deduction Time: ${remainingMins} mins`);
    doc.text(`Unpaid Leave Days: ${payslip.entry.unpaidLeaveDays}`);
    doc.moveDown();

    doc.fontSize(14).fillColor('#065f46').text(`NET PAYABLE: INR ${payslip.netPayable}`, { align: 'right' });
    doc.end();

    const buffer = await done;
    return { filename: `${payslip.payslipNumber}.pdf`, buffer };
  }

  async adjustEntry(
    user: AuthenticatedUser,
    entryId: string,
    dto: {
      basicAmount?: number;
      hraAmount?: number;
      allowanceAmount?: number;
      bonusAmount?: number;
      overtimeAmount?: number;
      otherDeductions?: number;
      deficitDeduction?: number;
      unpaidLeaveDeduction?: number;
      reason: string;
    },
  ) {
    if (!dto.reason || !dto.reason.trim()) {
      throw new BadRequestException('A description/reason is required to adjust a payroll entry or payslip');
    }

    const entry = await this.prisma.payrollEntry.findUnique({
      where: { id: entryId },
      include: { employee: true, payslip: true },
    });
    if (!entry) throw new NotFoundException('Payroll entry not found');
    if (entry.payslip?.paymentStatus === 'PAID' && !user.isSuperAdmin) {
      throw new ForbiddenException('Paid payslips cannot be modified except by Super Admin.');
    }

    const basic = new Decimal(dto.basicAmount ?? entry.basicAmount.toString());
    const hra = new Decimal(dto.hraAmount ?? entry.hraAmount.toString());
    const allowance = new Decimal(dto.allowanceAmount ?? entry.allowanceAmount.toString());
    const bonus = new Decimal(dto.bonusAmount ?? entry.bonusAmount.toString());
    const overtime = new Decimal(dto.overtimeAmount ?? entry.overtimeAmount.toString());
    const pf = new Decimal(entry.pfDeduction.toString());
    const esi = new Decimal(entry.esiDeduction.toString());
    const pt = new Decimal(entry.ptDeduction.toString());
    const unpaidDed = new Decimal(dto.unpaidLeaveDeduction ?? entry.unpaidLeaveDeduction.toString());
    const deficitDed = new Decimal(dto.deficitDeduction ?? entry.deficitDeduction.toString());
    const otherDed = new Decimal(dto.otherDeductions ?? entry.otherDeductions.toString());

    const grossEarnings = basic.plus(hra).plus(allowance).plus(bonus).plus(overtime).toDecimalPlaces(2);
    const totalDeductions = pf.plus(esi).plus(pt).plus(unpaidDed).plus(deficitDed).plus(otherDed).toDecimalPlaces(2);
    const netPayable = Decimal.max(0, grossEarnings.minus(totalDeductions)).toDecimalPlaces(2);

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextEntry = await tx.payrollEntry.update({
        where: { id: entryId },
        data: {
          basicAmount: basic.toString(),
          hraAmount: hra.toString(),
          allowanceAmount: allowance.toString(),
          bonusAmount: bonus.toString(),
          overtimeAmount: overtime.toString(),
          grossEarnings: grossEarnings.toString(),
          unpaidLeaveDeduction: unpaidDed.toString(),
          deficitDeduction: deficitDed.toString(),
          otherDeductions: otherDed.toString(),
          totalDeductions: totalDeductions.toString(),
          netPayable: netPayable.toString(),
          breakdown: {
            ...(typeof entry.breakdown === 'object' && entry.breakdown ? (entry.breakdown as Record<string, unknown>) : {}),
            adjustedBy: user.email,
            adjustmentReason: dto.reason.trim(),
            adjustedAt: new Date().toISOString(),
          },
        },
      });

      if (entry.payslip) {
        await tx.payslip.update({
          where: { id: entry.payslip.id },
          data: { netPayable: netPayable.toString() },
        });
      }

      // Recalculate run totals
      const allEntries = await tx.payrollEntry.findMany({ where: { payrollRunId: entry.payrollRunId } });
      const runGross = allEntries.reduce((s, e) => s.plus(e.grossEarnings.toString()), new Decimal(0));
      const runDed = allEntries.reduce((s, e) => s.plus(e.totalDeductions.toString()), new Decimal(0));
      const runNet = allEntries.reduce((s, e) => s.plus(e.netPayable.toString()), new Decimal(0));
      await tx.payrollRun.update({
        where: { id: entry.payrollRunId },
        data: {
          totalGross: runGross.toDecimalPlaces(2).toString(),
          totalDeductions: runDed.toDecimalPlaces(2).toString(),
          totalNet: runNet.toDecimalPlaces(2).toString(),
        },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'PAYROLL_ENTRY_ADJUSTED',
          module: 'payroll',
          entityType: 'PayrollEntry',
          entityId: entryId,
          beforeData: {
            grossEarnings: entry.grossEarnings.toString(),
            totalDeductions: entry.totalDeductions.toString(),
            netPayable: entry.netPayable.toString(),
          },
          afterData: {
            grossEarnings: grossEarnings.toString(),
            totalDeductions: totalDeductions.toString(),
            netPayable: netPayable.toString(),
          },
          reason: dto.reason.trim(),
        },
        tx,
      );

      return nextEntry;
    });

    return updated;
  }

  async raiseDispute(user: AuthenticatedUser, entryId: string, reason: string) {
    if (!user.employeeId) throw new BadRequestException('Employee profile required');
    const entry = await this.prisma.payrollEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.employeeId !== user.employeeId) {
      throw new ForbiddenException('You can only dispute your own payroll entry');
    }
    const dispute = await this.prisma.payrollDispute.create({
      data: { entryId, employeeId: user.employeeId, reason: reason.trim() },
    });
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'PAYROLL_DISPUTE_RAISED',
      module: 'payroll',
      entityType: 'PayrollDispute',
      entityId: dispute.id,
      afterData: { entryId, reason: reason.trim() },
    });
    return dispute;
  }

  listDisputes() {
    return this.prisma.payrollDispute.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true } },
        entry: { select: { id: true, periodYear: true, periodMonth: true, netPayable: true, status: true } },
      },
    });
  }

  async resolveDispute(
    user: AuthenticatedUser,
    disputeId: string,
    status: 'UNDER_REVIEW' | 'RESOLVED' | 'REJECTED',
    resolution: string,
  ) {
    const dispute = await this.prisma.payrollDispute.findUnique({ where: { id: disputeId } });
    if (!dispute) throw new NotFoundException('Payroll dispute not found');
    if (dispute.status === 'RESOLVED' || dispute.status === 'REJECTED') {
      throw new BadRequestException(`Dispute is already finalized (${dispute.status})`);
    }

    const updated = await this.prisma.payrollDispute.update({
      where: { id: disputeId },
      data: {
        status,
        resolution: resolution.trim(),
        resolvedById: status === 'RESOLVED' || status === 'REJECTED' ? user.id : null,
        resolvedAt: status === 'RESOLVED' || status === 'REJECTED' ? new Date() : null,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'PAYROLL_DISPUTE_UPDATED',
      module: 'payroll',
      entityType: 'PayrollDispute',
      entityId: disputeId,
      beforeData: { status: dispute.status },
      afterData: { status, resolution: resolution.trim() },
      reason: resolution.trim(),
    });
    return updated;
  }

  async updatePayslipPaymentStatus(
    user: AuthenticatedUser,
    payslipId: string,
    nextStatus: 'UNPAID' | 'PROCESSING' | 'PAID',
  ) {
    const ALLOWED_TRANSITIONS: Record<string, string[]> = {
      UNPAID: ['PROCESSING', 'PAID'],
      PROCESSING: ['PAID', 'UNPAID'],
      PAID: [],
    };
    const payslip = await this.prisma.payslip.findUnique({ where: { id: payslipId } });
    if (!payslip) throw new NotFoundException('Payslip not found');

    const allowed = ALLOWED_TRANSITIONS[payslip.paymentStatus] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(
        `Invalid payment status transition: ${payslip.paymentStatus} → ${nextStatus}`,
      );
    }

    const updated = await this.prisma.payslip.update({
      where: { id: payslipId },
      data: { paymentStatus: nextStatus },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'PAYSLIP_PAYMENT_STATUS_UPDATED',
      module: 'payroll',
      entityType: 'Payslip',
      entityId: payslipId,
      beforeData: { paymentStatus: payslip.paymentStatus },
      afterData: { paymentStatus: nextStatus },
    });
    return updated;
  }
}

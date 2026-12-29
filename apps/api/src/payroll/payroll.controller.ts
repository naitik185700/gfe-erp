import { Body, Controller, Get, Param, Patch, Post, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString } from 'class-validator';
import { Response } from 'express';
import { PayrollService } from './payroll.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class SetSalaryDto {
  @IsString() employeeId: string;
  @IsNumber() monthlyGross: number;
  @IsOptional() @IsNumber() basicSalary?: number;
  @IsOptional() @IsNumber() hra?: number;
  @IsOptional() @IsNumber() allowances?: number;
  @IsOptional() @IsBoolean() pfApplicable?: boolean;
  @IsOptional() @IsBoolean() esiApplicable?: boolean;
  @IsOptional() @IsBoolean() ptApplicable?: boolean;
  @IsString() effectiveFrom: string;
}

class RunPayrollDto {
  @IsInt() year: number;
  @IsInt() month: number;
  @IsOptional() @IsString() notes?: string;
}

class DisputeDto {
  @IsString() reason: string;
}

class ResolveDisputeDto {
  @IsEnum(['UNDER_REVIEW', 'RESOLVED', 'REJECTED']) status: 'UNDER_REVIEW' | 'RESOLVED' | 'REJECTED';
  @IsString() resolution: string;
}

class UpdatePaymentStatusDto {
  @IsEnum(['UNPAID', 'PROCESSING', 'PAID']) paymentStatus: 'UNPAID' | 'PROCESSING' | 'PAID';
}

class AdjustEntryDto {
  @IsOptional() @IsNumber() basicAmount?: number;
  @IsOptional() @IsNumber() hraAmount?: number;
  @IsOptional() @IsNumber() allowanceAmount?: number;
  @IsOptional() @IsNumber() bonusAmount?: number;
  @IsOptional() @IsNumber() overtimeAmount?: number;
  @IsOptional() @IsNumber() otherDeductions?: number;
  @IsOptional() @IsNumber() deficitDeduction?: number;
  @IsOptional() @IsNumber() unpaidLeaveDeduction?: number;
  @IsString() reason: string;
}

@ApiTags('Payroll & Payslips')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('payroll')
export class PayrollController {
  constructor(private readonly service: PayrollService) {}

  @Post('salaries')
  @RequirePermissions('payroll.manage')
  setSalary(@CurrentUser() user: AuthenticatedUser, @Body() dto: SetSalaryDto) {
    return this.service.setEmployeeSalary(user, dto);
  }

  @Post('runs')
  @RequirePermissions('payroll.manage')
  runPayroll(@CurrentUser() user: AuthenticatedUser, @Body() dto: RunPayrollDto) {
    return this.service.runPayroll(user, dto);
  }

  @Get('runs')
  @RequirePermissions('payroll.read')
  listRuns() {
    return this.service.listRuns();
  }

  @Post('runs/:id/approve-lock')
  @RequirePermissions('payroll.approve')
  approveLock(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.approveAndLockRun(user, id);
  }

  @Get('payslips')
  @RequirePermissions('payslips.read_own')
  listPayslips(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listPayslips(user);
  }

  @Get('payslips/:id/pdf')
  @RequirePermissions('payslips.read_own')
  async downloadPdf(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.service.generatePayslipPdfBuffer(user, id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Patch('entries/:id/adjust')
  @RequirePermissions('payroll.manage')
  adjustEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AdjustEntryDto,
  ) {
    return this.service.adjustEntry(user, id, dto);
  }

  @Post('entries/:id/dispute')
  @RequirePermissions('payslips.read_own')
  raiseDispute(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: DisputeDto,
  ) {
    return this.service.raiseDispute(user, id, dto.reason);
  }

  @Get('disputes')
  @RequirePermissions('payroll.read')
  listDisputes() {
    return this.service.listDisputes();
  }

  @Patch('disputes/:id/resolve')
  @RequirePermissions('payroll.approve')
  resolveDispute(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ResolveDisputeDto,
  ) {
    return this.service.resolveDispute(user, id, dto.status, dto.resolution);
  }

  @Patch('payslips/:id/payment-status')
  @RequirePermissions('payroll.approve')
  updatePaymentStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdatePaymentStatusDto,
  ) {
    return this.service.updatePayslipPaymentStatus(user, id, dto.paymentStatus);
  }
}

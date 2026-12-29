import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { LeaveService } from './leave.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class CreateLeaveTypeDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsBoolean() isPaid?: boolean;
  @IsOptional() @IsNumber() @Min(0) annualEntitlement?: number;
  @IsOptional() @IsNumber() @Min(0) accrualPerMonth?: number;
  @IsOptional() @IsNumber() @Min(0) maxCarryForward?: number;
  @IsOptional() @IsBoolean() encashable?: boolean;
  @IsOptional() @IsBoolean() requiresDocument?: boolean;
}

class UpdateLeaveTypeDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsBoolean() isPaid?: boolean;
  @IsOptional() @IsNumber() @Min(0) annualEntitlement?: number;
  @IsOptional() @IsNumber() @Min(0) accrualPerMonth?: number;
  @IsOptional() @IsNumber() @Min(0) maxCarryForward?: number;
  @IsOptional() @IsBoolean() encashable?: boolean;
  @IsOptional() @IsBoolean() requiresDocument?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class CreateHolidayDto {
  @IsString() name: string;
  @IsString() date: string;
  @IsOptional() @IsString() officeId?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsBoolean() isPaid?: boolean;
  @IsOptional() @IsBoolean() isOptional?: boolean;
}

class ApplyLeaveDto {
  @IsString() leaveTypeId: string;
  @IsString() startDate: string;
  @IsString() endDate: string;
  @IsString() reason: string;
  @IsOptional() @IsBoolean() isHalfDay?: boolean;
  @IsOptional() @IsString() attachmentKey?: string;
}

class DecideLeaveDto {
  @IsEnum(['APPROVED', 'REJECTED']) decision: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() comment?: string;
}

@ApiTags('Leave Management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('leave')
export class LeaveController {
  constructor(private readonly service: LeaveService) {}

  @Get('types')
  @RequirePermissions('leave.read')
  listTypes(@Query('includeInactive') includeInactive?: string) {
    return this.service.listTypes(includeInactive === 'true');
  }

  @Post('types')
  @RequirePermissions('leave.manage')
  createType(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateLeaveTypeDto) {
    return this.service.createType(user, dto);
  }

  @Patch('types/:id')
  @RequirePermissions('leave.manage')
  updateType(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateLeaveTypeDto) {
    return this.service.updateType(user, id, dto);
  }

  @Get('holidays')
  @RequirePermissions('leave.read')
  listHolidays(@Query('year') year?: string) {
    return this.service.listHolidays(year ? parseInt(year, 10) : undefined);
  }

  @Post('holidays')
  @RequirePermissions('leave.manage')
  createHoliday(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateHolidayDto) {
    return this.service.createHoliday(user, dto);
  }

  @Delete('holidays/:id')
  @RequirePermissions('leave.manage')
  deleteHoliday(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.deleteHoliday(user, id);
  }

  @Get('balances')
  @RequirePermissions('leave.read')
  getBalances(
    @CurrentUser() user: AuthenticatedUser,
    @Query('employeeId') employeeId?: string,
    @Query('year') year?: string,
  ) {
    return this.service.getBalances(user, employeeId, year ? parseInt(year, 10) : undefined);
  }

  @Post('apply')
  @RequirePermissions('leave.apply')
  apply(@CurrentUser() user: AuthenticatedUser, @Body() dto: ApplyLeaveDto) {
    return this.service.apply(user, dto);
  }

  @Get()
  @RequirePermissions('leave.read')
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.service.findAll(user);
  }

  @Post(':id/decide')
  @RequirePermissions('leave.approve')
  decide(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: DecideLeaveDto) {
    return this.service.decide(user, id, dto.decision, dto.comment);
  }
}

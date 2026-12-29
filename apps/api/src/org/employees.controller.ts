import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { EmployeeStatus, EmploymentType } from '@prisma/client';
import { IsBoolean, IsEmail, IsEnum, IsNumber, IsObject, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { EmployeesService } from './employees.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class CreateEmployeeDto {
  @IsString() fullName: string;
  @IsEmail() officialEmail: string;
  @IsOptional() @IsString() mobileNumber?: string;
  @IsOptional() @IsString() designation?: string;
  @IsOptional() @IsEnum(EmploymentType) employmentType?: EmploymentType;
  @IsString() joiningDate: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() teamId?: string;
  @IsOptional() @IsString() officeId?: string;
  @IsOptional() @IsString() shiftScheduleId?: string;
  @IsOptional() @IsString() reportingManagerId?: string;
  @IsOptional() @IsObject() bankDetails?: Record<string, unknown>;
  @IsOptional() @IsObject() taxInfo?: Record<string, unknown>;
  @IsOptional() @IsBoolean() createLoginAccount?: boolean;
  @IsOptional() @IsString() @MinLength(8) initialPassword?: string;
  @IsOptional() @IsNumber() @Min(0) monthlySalary?: number;
}

class UpdateEmployeeDto {
  @IsOptional() @IsString() fullName?: string;
  @IsOptional() @IsString() mobileNumber?: string | null;
  @IsOptional() @IsString() designation?: string | null;
  @IsOptional() @IsEnum(EmploymentType) employmentType?: EmploymentType;
  @IsOptional() @IsEnum(EmployeeStatus) status?: EmployeeStatus;
  @IsOptional() @IsString() joiningDate?: string;
  @IsOptional() @IsString() departmentId?: string | null;
  @IsOptional() @IsString() teamId?: string | null;
  @IsOptional() @IsString() officeId?: string | null;
  @IsOptional() @IsString() shiftScheduleId?: string | null;
  @IsOptional() @IsString() reportingManagerId?: string | null;
  @IsOptional() @IsNumber() @Min(0) monthlySalary?: number | null;
  @IsOptional() @IsObject() bankDetails?: Record<string, unknown>;
  @IsOptional() @IsObject() taxInfo?: Record<string, unknown>;
}

class TransferEmployeeDto {
  @IsOptional() @IsString() toDepartmentId?: string;
  @IsOptional() @IsString() toTeamId?: string;
  @IsOptional() @IsString() toDesignation?: string;
  @IsString() reason: string;
  @IsString() effectiveDate: string;
}

class OffboardEmployeeDto {
  @IsEnum(EmployeeStatus) status: EmployeeStatus;
  @IsOptional() @IsString() reason?: string;
  @IsOptional() @IsString() exitDate?: string;
}

class RegisterDeviceDto {
  @IsString() deviceName: string;
  @IsString() deviceFingerprint: string;
  @IsOptional() @IsString() macAddress?: string;
  @IsOptional() @IsString() platform?: string;
}

class AuthorizeDeviceDto {
  @IsBoolean() isAuthorized: boolean;
}

class CreateLoginDto {
  @IsString() @MinLength(8) initialPassword: string;
}

@ApiTags('Employees')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('employees')
export class EmployeesController {
  constructor(private readonly service: EmployeesService) {}

  @Get()
  @RequirePermissions('employees.read')
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query('departmentId') departmentId?: string,
    @Query('teamId') teamId?: string,
    @Query('status') status?: EmployeeStatus,
    @Query('search') search?: string,
  ) {
    return this.service.findAll(user, { departmentId, teamId, status, search });
  }

  @Get(':id')
  @RequirePermissions('employees.read')
  findOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @RequirePermissions('employees.create')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateEmployeeDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @RequirePermissions('employees.edit')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateEmployeeDto,
  ) {
    return this.service.update(user, id, dto);
  }

  @Post(':id/transfer')
  @RequirePermissions('employees.transfer')
  transfer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: TransferEmployeeDto,
  ) {
    return this.service.transfer(user, id, dto);
  }

  @Post(':id/create-login')
  @RequirePermissions('employees.edit')
  createLoginAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateLoginDto,
  ) {
    return this.service.createLoginAccount(user, id, dto.initialPassword);
  }

  @Post(':id/offboard')
  @RequirePermissions('employees.delete')
  offboard(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: OffboardEmployeeDto,
  ) {
    return this.service.offboard(user, id, dto.status, dto.reason, dto.exitDate);
  }

  @Delete(':id')
  @RequirePermissions('employees.delete')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.deleteEmployee(user, id);
  }

  @Post(':id/devices')
  @RequirePermissions('employees.read')
  registerDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RegisterDeviceDto,
  ) {
    return this.service.registerDevice(user, id, dto);
  }

  @Patch(':id/devices/:deviceId/authorize')
  @RequirePermissions('devices.manage')
  authorizeDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('deviceId') deviceId: string,
    @Body() dto: AuthorizeDeviceDto,
  ) {
    return this.service.authorizeDevice(user, id, deviceId, dto.isAuthorized);
  }

  @Delete(':id/devices/:deviceId')
  @RequirePermissions('devices.manage')
  revokeDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('deviceId') deviceId: string,
  ) {
    return this.service.revokeDevice(user, id, deviceId);
  }
}

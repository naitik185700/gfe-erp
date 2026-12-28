import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { EmployeeStatus, EmploymentType } from '@prisma/client';
import { IsBoolean, IsEmail, IsEnum, IsObject, IsOptional, IsString } from 'class-validator';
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
  @IsOptional() @IsString() initialPassword?: string;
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
  ) {
    return this.service.findAll(user, { departmentId, teamId, status });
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

  @Post(':id/transfer')
  @RequirePermissions('employees.transfer')
  transfer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: TransferEmployeeDto,
  ) {
    return this.service.transfer(user, id, dto);
  }

  @Post(':id/offboard')
  @RequirePermissions('employees.delete')
  offboard(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: OffboardEmployeeDto,
  ) {
    return this.service.offboard(user, id, dto.status, dto.reason);
  }
}

import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { DepartmentsService } from './departments.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class CreateDepartmentDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() headEmployeeId?: string;
  @IsOptional() @IsString() hrEmployeeId?: string;
  @IsOptional() @IsString() shiftScheduleId?: string;
  @IsOptional() @IsString() attendancePolicyId?: string;
}

class UpdateDepartmentDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() headEmployeeId?: string | null;
  @IsOptional() @IsString() hrEmployeeId?: string | null;
  @IsOptional() @IsString() shiftScheduleId?: string | null;
  @IsOptional() @IsString() attendancePolicyId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@ApiTags('Departments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly service: DepartmentsService) {}

  @Get()
  @RequirePermissions('departments.read')
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.service.findAll(user);
  }

  @Get(':id')
  @RequirePermissions('departments.read')
  findOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @RequirePermissions('departments.create')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateDepartmentDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @RequirePermissions('departments.edit')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateDepartmentDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('departments.delete')
  deactivate(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.deactivate(user, id);
  }
}

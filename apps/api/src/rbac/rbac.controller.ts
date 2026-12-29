import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PermissionEffect, ScopeType } from '@prisma/client';
import { IsArray, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { RbacService } from './rbac.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from './permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from './permissions.decorator';

class CreateRoleDto {
  @IsString()
  code: string;

  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsInt()
  hierarchy?: number;

  @IsOptional()
  @IsArray()
  permissions?: Array<{ permissionCode: string; scopeType?: ScopeType }>;
}

class UpdateRolePermissionsDto {
  @IsArray()
  permissions: Array<{ permissionCode: string; scopeType?: ScopeType }>;
}

class AssignRoleDto {
  @IsString()
  userId: string;

  @IsString()
  roleId: string;

  @IsOptional()
  @IsEnum(ScopeType)
  scopeType?: ScopeType;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  teamId?: string;
}

class CreateOverrideDto {
  @IsString()
  userId: string;

  @IsString()
  permissionCode: string;

  @IsEnum(PermissionEffect)
  effect: PermissionEffect;

  @IsOptional()
  @IsEnum(ScopeType)
  scopeType?: ScopeType;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  teamId?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  expiresAt?: string;
}

@ApiTags('RBAC & Permissions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('rbac')
export class RbacController {
  constructor(private readonly rbacService: RbacService) {}

  @Get('permissions')
  @RequirePermissions('roles.read')
  listPermissions() {
    return this.rbacService.listPermissions();
  }

  @Get('roles')
  @RequirePermissions('roles.read')
  listRoles() {
    return this.rbacService.listRoles();
  }

  @Get('users')
  @RequirePermissions('roles.read')
  listUsers() {
    return this.rbacService.listUsers();
  }

  @Post('roles')
  @RequirePermissions('roles.create')
  createRole(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateRoleDto) {
    return this.rbacService.createRole(user, dto);
  }

  @Put('roles/:id/permissions')
  @RequirePermissions('roles.edit')
  updateRolePermissions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateRolePermissionsDto,
  ) {
    return this.rbacService.updateRolePermissions(user, id, dto.permissions);
  }

  @Delete('roles/:id')
  @RequirePermissions('roles.delete')
  deleteRole(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.rbacService.deleteRole(user, id);
  }

  @Post('assign-role')
  @RequirePermissions('roles.assign')
  assignRole(@CurrentUser() user: AuthenticatedUser, @Body() dto: AssignRoleDto) {
    return this.rbacService.assignRoleToUser(user, dto);
  }

  @Post('overrides')
  @RequirePermissions('roles.assign')
  createOverride(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateOverrideDto) {
    return this.rbacService.createUserOverride(user, dto);
  }
}

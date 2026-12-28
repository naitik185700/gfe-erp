import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { TeamsService } from './teams.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class CreateTeamDto {
  @IsString() departmentId: string;
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() leaderEmployeeId?: string;
  @IsOptional() @IsString() attendancePolicyId?: string;
}

class UpdateTeamDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() leaderEmployeeId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@ApiTags('Teams')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('teams')
export class TeamsController {
  constructor(private readonly service: TeamsService) {}

  @Get()
  @RequirePermissions('teams.read')
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('departmentId') departmentId?: string) {
    return this.service.findAll(user, departmentId);
  }

  @Post()
  @RequirePermissions('teams.create')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateTeamDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @RequirePermissions('teams.edit')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateTeamDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('teams.delete')
  deactivate(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.deactivate(user, id);
  }
}

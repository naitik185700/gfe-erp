import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { LeaveService } from './leave.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class ApplyLeaveDto {
  @IsString() leaveTypeId: string;
  @IsString() startDate: string;
  @IsString() endDate: string;
  @IsString() reason: string;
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
  listTypes() {
    return this.service.listTypes();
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

import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ActivityState } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { ActivityService } from './activity.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class ActivityHeartbeatDto {
  @IsEnum(ActivityState) state: ActivityState;
  @IsInt() durationSecs: number;
  @IsOptional() @IsString() appName?: string;
  @IsOptional() @IsString() deviceId?: string;
}

@ApiTags('Activity Monitoring')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('activity')
export class ActivityController {
  constructor(private readonly service: ActivityService) {}

  @Post('heartbeat')
  heartbeat(@CurrentUser() user: AuthenticatedUser, @Body() dto: ActivityHeartbeatDto) {
    return this.service.reportHeartbeat(user, dto);
  }

  @Get('summary')
  @RequirePermissions('activity.read')
  summary(@Query('date') date?: string) {
    return this.service.getSummary(date);
  }
}

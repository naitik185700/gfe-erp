import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BreakType } from '@prisma/client';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString } from 'class-validator';
import { BreaksService } from './breaks.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class StartBreakDto {
  @IsEnum(BreakType) type: BreakType;
  @IsOptional() @IsString() reason?: string;
  @IsOptional() @IsBoolean() isEmergencyOverride?: boolean;
}

class EndBreakDto {
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsNumber() accuracy?: number;
}

@ApiTags('Break Management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('breaks')
export class BreaksController {
  constructor(private readonly service: BreaksService) {}

  @Post('start')
  @RequirePermissions('breaks.take')
  start(@CurrentUser() user: AuthenticatedUser, @Body() dto: StartBreakDto) {
    return this.service.startBreak(user, dto);
  }

  @Post('end')
  @RequirePermissions('breaks.take')
  end(@CurrentUser() user: AuthenticatedUser, @Body() dto: EndBreakDto) {
    return this.service.endBreak(user, dto);
  }

  @Get('active')
  @RequirePermissions('breaks.read')
  active(@CurrentUser() user: AuthenticatedUser) {
    return this.service.getActiveBreaks(user);
  }

  @Get('today')
  @RequirePermissions('breaks.read')
  todayHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.service.getTodayHistory(user);
  }
}

import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AttendanceState } from '@prisma/client';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString } from 'class-validator';
import { Request, Response } from 'express';
import { AttendanceService } from './attendance.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class CheckInDto {
  @IsOptional() @IsString() deviceId?: string;
  @IsOptional() @IsString() imageBase64?: string;
  @IsOptional() @IsString() imageMimeType?: string;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsNumber() accuracy?: number;
}

class LocationStatusDto {
  @IsBoolean() locationEnabled: boolean;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsNumber() accuracy?: number;
}

class CorrectAttendanceDto {
  @IsOptional() @IsString() checkInAt?: string;
  @IsOptional() @IsString() checkOutAt?: string;
  @IsOptional() @IsEnum(AttendanceState) state?: AttendanceState;
  @IsString() reason: string;
}

@ApiTags('Attendance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly service: AttendanceService) {}

  @Post('check-in')
  @RequirePermissions('attendance.checkin')
  checkIn(@CurrentUser() user: AuthenticatedUser, @Body() dto: CheckInDto, @Req() req: Request) {
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '0.0.0.0';
    return this.service.checkIn(user, { ...dto, clientIp });
  }

  @Post('location-status')
  @RequirePermissions('attendance.checkin')
  locationStatus(@CurrentUser() user: AuthenticatedUser, @Body() dto: LocationStatusDto) {
    return this.service.reportLocationStatus(user, dto);
  }

  @Post('check-out')
  @RequirePermissions('attendance.checkin')
  checkOut(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '0.0.0.0';
    return this.service.checkOut(user, clientIp);
  }

  @Get('my-recovery')
  @RequirePermissions('attendance.read')
  myRecovery(@CurrentUser() user: AuthenticatedUser) {
    return this.service.getMyRecoverySummary(user);
  }

  @Get('my-workspace')
  @RequirePermissions('attendance.read')
  myWorkspace(@CurrentUser() user: AuthenticatedUser) {
    return this.service.getMyWorkspace(user);
  }

  @Get('sessions')
  @RequirePermissions('attendance.read')
  findSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
    @Query('employeeId') employeeId?: string,
    @Query('departmentId') departmentId?: string,
  ) {
    return this.service.findSessions(user, { date, employeeId, departmentId });
  }

  @Get('sessions/:id/image')
  @RequirePermissions('attendance.read')
  async getCheckInImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const buffer = await this.service.getCheckInImage(user, id);
    res.set({
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, max-age=300',
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Patch('sessions/:id/correct')
  @RequirePermissions('attendance.correct')
  correctSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CorrectAttendanceDto,
  ) {
    return this.service.correctSession(user, id, dto);
  }
}

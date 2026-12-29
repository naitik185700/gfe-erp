import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, WfhDurationType } from '@prisma/client';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { WfhService } from './wfh.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class ApplyWfhDto {
  @IsString() wfhDate: string;
  @IsOptional() @IsEnum(WfhDurationType) durationType?: WfhDurationType;
  @IsString() reason: string;
  @IsOptional() @IsString() attachmentKey?: string;
}

class DecideWfhDto {
  @IsEnum(['APPROVED', 'REJECTED']) decision: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() comment?: string;
}

class BulkWfhDto {
  @IsString() wfhDate: string;
  @IsOptional() @IsEnum(WfhDurationType) durationType?: WfhDurationType;
  @IsString() reason: string;
}

@ApiTags('Work From Home')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('wfh')
export class WfhController {
  constructor(private readonly service: WfhService) {}

  @Post('apply')
  @RequirePermissions('wfh.apply')
  apply(@CurrentUser() user: AuthenticatedUser, @Body() dto: ApplyWfhDto) {
    return this.service.apply(user, dto);
  }

  @Get()
  @RequirePermissions('wfh.read')
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('status') status?: ApprovalStatus) {
    return this.service.findAll(user, status);
  }

  @Post('bulk-allow')
  @RequirePermissions('wfh.approve')
  allowBulk(@CurrentUser() user: AuthenticatedUser, @Body() dto: BulkWfhDto) {
    return this.service.allowBulkWfh(user, dto);
  }

  @Post(':id/decide')
  @RequirePermissions('wfh.approve')
  decide(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: DecideWfhDto) {
    return this.service.decide(user, id, dto.decision, dto.comment);
  }

  @Post(':id/cancel')
  @RequirePermissions('wfh.apply')
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.cancel(user, id);
  }
}

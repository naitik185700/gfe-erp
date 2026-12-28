import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class CreatePolicyVersionDto {
  @IsOptional() @IsBoolean() requireOfficeWifi?: boolean;
  @IsOptional() @IsBoolean() requireCheckInImage?: boolean;
  @IsOptional() @IsInt() scheduledPresenceMins?: number;
  @IsOptional() @IsInt() requiredProductiveMins?: number;
  @IsOptional() @IsBoolean() breaksPaid?: boolean;
  @IsOptional() @IsInt() shortBreakCount?: number;
  @IsOptional() @IsInt() shortBreakDurationMins?: number;
  @IsOptional() @IsInt() lunchDurationMins?: number;
  @IsOptional() @IsInt() firstBreakEligibilityMins?: number;
  @IsOptional() @IsInt() minGapBetweenBreaksMins?: number;
  @IsOptional() @IsInt() maxSimultaneousBreaks?: number;
  @IsOptional() @IsInt() disconnectGraceMins?: number;
  @IsOptional() @IsInt() idleThresholdMins?: number;
  @IsOptional() @IsBoolean() activityMonitoringEnabled?: boolean;
  @IsString() changeReason: string;
}

@ApiTags('Versioned Policies')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('policies')
export class PoliciesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('policies.read')
  listPolicies() {
    return this.prisma.attendancePolicy.findMany({
      include: {
        versions: { orderBy: { versionNumber: 'desc' } },
      },
    });
  }

  /**
   * Always creates a NEW version rather than mutating historical versions.
   * Historical attendance sessions and payroll runs stay linked to their original version.
   */
  @Post(':policyId/versions')
  @RequirePermissions('policies.manage')
  async createVersion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('policyId') policyId: string,
    @Body() dto: CreatePolicyVersionDto,
  ) {
    const latest = await this.prisma.attendancePolicyVersion.findFirst({
      where: { policyId },
      orderBy: { versionNumber: 'desc' },
    });

    const nextVersion = (latest?.versionNumber ?? 0) + 1;
    const { changeReason, ...overrides } = dto;

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.attendancePolicyVersion.updateMany({
        where: { policyId, isActive: true },
        data: { isActive: false },
      });

      const ver = await tx.attendancePolicyVersion.create({
        data: {
          policyId,
          versionNumber: nextVersion,
          isActive: true,
          requireOfficeWifi: overrides.requireOfficeWifi ?? latest?.requireOfficeWifi ?? true,
          requireCheckInImage: overrides.requireCheckInImage ?? latest?.requireCheckInImage ?? true,
          scheduledPresenceMins: overrides.scheduledPresenceMins ?? latest?.scheduledPresenceMins ?? 480,
          requiredProductiveMins: overrides.requiredProductiveMins ?? latest?.requiredProductiveMins ?? 435,
          breaksPaid: overrides.breaksPaid ?? latest?.breaksPaid ?? true,
          shortBreakCount: overrides.shortBreakCount ?? latest?.shortBreakCount ?? 2,
          shortBreakDurationMins: overrides.shortBreakDurationMins ?? latest?.shortBreakDurationMins ?? 15,
          lunchDurationMins: overrides.lunchDurationMins ?? latest?.lunchDurationMins ?? 15,
          firstBreakEligibilityMins: overrides.firstBreakEligibilityMins ?? latest?.firstBreakEligibilityMins ?? 90,
          minGapBetweenBreaksMins: overrides.minGapBetweenBreaksMins ?? latest?.minGapBetweenBreaksMins ?? 60,
          maxSimultaneousBreaks: overrides.maxSimultaneousBreaks ?? latest?.maxSimultaneousBreaks ?? 2,
          disconnectGraceMins: overrides.disconnectGraceMins ?? latest?.disconnectGraceMins ?? 5,
          idleThresholdMins: overrides.idleThresholdMins ?? latest?.idleThresholdMins ?? 15,
          activityMonitoringEnabled:
            overrides.activityMonitoringEnabled ?? latest?.activityMonitoringEnabled ?? false,
          createdById: user.id,
          changeReason,
        },
      });

      await this.audit.log(
        {
          actorId: user.id,
          actorEmail: user.email,
          action: 'POLICY_VERSION_CREATED',
          module: 'policies',
          entityType: 'AttendancePolicyVersion',
          entityId: ver.id,
          afterData: { policyId, versionNumber: nextVersion, changeReason },
          reason: changeReason,
        },
        tx,
      );

      return ver;
    });

    return created;
  }
}

import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../rbac/permissions.guard';
import { AuthenticatedUser, CurrentUser, RequirePermissions } from '../rbac/permissions.decorator';

class CreateOfficeDto {
  @IsString() name: string;
  @IsString() code: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() timezone?: string;
}

class UpdateOfficeDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() address?: string | null;
  @IsOptional() @IsString() city?: string | null;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class CreateShiftScheduleDto {
  @IsString() name: string;
  @IsString() officeStartTime: string;
  @IsString() officeEndTime: string;
  @IsOptional() @IsInt() @Min(60) scheduledPresenceMins?: number;
  @IsOptional() @IsInt() @Min(60) requiredProductiveMins?: number;
  @IsOptional() @IsBoolean() breaksPaid?: boolean;
  @IsOptional() @IsInt() @Min(0) lateGraceMins?: number;
  @IsOptional() @IsInt() @Min(0) earlyExitGraceMins?: number;
  @IsOptional() @IsInt() @Min(60) halfDayThresholdMins?: number;
  @IsOptional() @IsArray() workingDays?: number[];
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

class UpdateShiftScheduleDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() officeStartTime?: string;
  @IsOptional() @IsString() officeEndTime?: string;
  @IsOptional() @IsInt() @Min(60) scheduledPresenceMins?: number;
  @IsOptional() @IsInt() @Min(60) requiredProductiveMins?: number;
  @IsOptional() @IsBoolean() breaksPaid?: boolean;
  @IsOptional() @IsInt() @Min(0) lateGraceMins?: number;
  @IsOptional() @IsInt() @Min(0) earlyExitGraceMins?: number;
  @IsOptional() @IsInt() @Min(60) halfDayThresholdMins?: number;
  @IsOptional() @IsArray() workingDays?: number[];
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

@ApiTags('Offices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('offices')
export class OfficesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  findAll() {
    return this.prisma.office.findMany({
      orderBy: { name: 'asc' },
      include: {
        networks: { select: { id: true, name: true, ispName: true, allowedPublicIps: true, isActive: true } },
        _count: { select: { employees: true, networkAgents: true } },
      },
    });
  }

  @Post()
  @RequirePermissions('settings.manage')
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateOfficeDto) {
    const code = dto.code.trim().toUpperCase();
    const exists = await this.prisma.office.findUnique({ where: { code } });
    if (exists) throw new ConflictException('Office code already exists');

    const created = await this.prisma.office.create({
      data: {
        name: dto.name.trim(),
        code,
        address: dto.address?.trim() || null,
        city: dto.city?.trim() || null,
        timezone: dto.timezone?.trim() || 'Asia/Kolkata',
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'OFFICE_CREATED',
      module: 'settings',
      entityType: 'Office',
      entityId: created.id,
      afterData: created,
    });

    return created;
  }

  @Patch(':id')
  @RequirePermissions('settings.manage')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateOfficeDto,
  ) {
    const existing = await this.prisma.office.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Office not found');

    const updated = await this.prisma.office.update({ where: { id }, data: dto });
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'OFFICE_UPDATED',
      module: 'settings',
      entityType: 'Office',
      entityId: id,
      beforeData: existing,
      afterData: updated,
    });

    return updated;
  }

  @Delete(':id')
  @RequirePermissions('settings.manage')
  async deactivate(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    const existing = await this.prisma.office.findUnique({
      where: { id },
      include: { _count: { select: { employees: { where: { deletedAt: null, status: { in: ['ACTIVE', 'PROBATION'] } } } } } },
    });
    if (!existing) throw new NotFoundException('Office not found');
    if (existing._count.employees > 0) {
      throw new BadRequestException('Cannot deactivate an office with active employees assigned');
    }

    const updated = await this.prisma.office.update({
      where: { id },
      data: { isActive: false },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'OFFICE_DEACTIVATED',
      module: 'settings',
      entityType: 'Office',
      entityId: id,
    });

    return updated;
  }
}

@ApiTags('Shift Schedules')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('shift-schedules')
export class ShiftSchedulesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  findAll() {
    return this.prisma.shiftSchedule.findMany({
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: {
        _count: { select: { employees: true, departments: true } },
      },
    });
  }

  @Post()
  @RequirePermissions('settings.manage')
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateShiftScheduleDto) {
    const exists = await this.prisma.shiftSchedule.findUnique({ where: { name: dto.name.trim() } });
    if (exists) throw new ConflictException('Shift schedule with this name already exists');

    const created = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.shiftSchedule.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      }
      return tx.shiftSchedule.create({
        data: {
          name: dto.name.trim(),
          officeStartTime: dto.officeStartTime,
          officeEndTime: dto.officeEndTime,
          scheduledPresenceMins: dto.scheduledPresenceMins ?? 480,
          requiredProductiveMins: dto.requiredProductiveMins ?? 435,
          breaksPaid: dto.breaksPaid ?? true,
          lateGraceMins: dto.lateGraceMins ?? 15,
          earlyExitGraceMins: dto.earlyExitGraceMins ?? 10,
          halfDayThresholdMins: dto.halfDayThresholdMins ?? 240,
          workingDays: dto.workingDays ?? [1, 2, 3, 4, 5, 6],
          isDefault: dto.isDefault ?? false,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'SHIFT_SCHEDULE_CREATED',
      module: 'settings',
      entityType: 'ShiftSchedule',
      entityId: created.id,
      afterData: created,
    });

    return created;
  }

  @Patch(':id')
  @RequirePermissions('settings.manage')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateShiftScheduleDto,
  ) {
    const existing = await this.prisma.shiftSchedule.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Shift schedule not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.shiftSchedule.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } });
      }
      return tx.shiftSchedule.update({ where: { id }, data: dto });
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'SHIFT_SCHEDULE_UPDATED',
      module: 'settings',
      entityType: 'ShiftSchedule',
      entityId: id,
      beforeData: existing,
      afterData: updated,
    });

    return updated;
  }
}

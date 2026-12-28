import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RbacResolverService } from '../rbac/rbac-resolver.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacResolverService,
  ) {}

  async findAll(user: AuthenticatedUser) {
    const all = await this.prisma.department.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
      include: {
        headEmployee: { select: { id: true, fullName: true, employeeCode: true } },
        hrEmployee: { select: { id: true, fullName: true, employeeCode: true } },
        shiftSchedule: { select: { id: true, name: true, officeStartTime: true, officeEndTime: true } },
        _count: { select: { employees: true, teams: true } },
      },
    });
    return all.filter((d) => this.rbac.canAccessDepartment(user, 'departments.read', d.id));
  }

  async findOne(user: AuthenticatedUser, id: string) {
    if (!this.rbac.canAccessDepartment(user, 'departments.read', id)) {
      throw new ForbiddenException('Access denied to this department');
    }
    const dept = await this.prisma.department.findUnique({
      where: { id },
      include: {
        headEmployee: { select: { id: true, fullName: true, employeeCode: true } },
        hrEmployee: { select: { id: true, fullName: true, employeeCode: true } },
        teams: { where: { deletedAt: null }, include: { _count: { select: { employees: true } } } },
        _count: { select: { employees: true } },
      },
    });
    if (!dept || dept.deletedAt) throw new NotFoundException('Department not found');
    return dept;
  }

  async create(
    user: AuthenticatedUser,
    dto: {
      code: string;
      name: string;
      description?: string;
      headEmployeeId?: string;
      hrEmployeeId?: string;
      shiftScheduleId?: string;
      attendancePolicyId?: string;
    },
  ) {
    const code = dto.code.trim().toUpperCase();
    const exists = await this.prisma.department.findFirst({
      where: { OR: [{ code }, { name: dto.name.trim() }] },
    });
    if (exists) throw new ConflictException('Department with this code or name already exists');

    const created = await this.prisma.department.create({
      data: {
        code,
        name: dto.name.trim(),
        description: dto.description,
        headEmployeeId: dto.headEmployeeId || null,
        hrEmployeeId: dto.hrEmployeeId || null,
        shiftScheduleId: dto.shiftScheduleId || null,
        attendancePolicyId: dto.attendancePolicyId || null,
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'DEPARTMENT_CREATED',
      module: 'departments',
      entityType: 'Department',
      entityId: created.id,
      afterData: created,
    });

    return created;
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    dto: {
      name?: string;
      description?: string;
      headEmployeeId?: string | null;
      hrEmployeeId?: string | null;
      shiftScheduleId?: string | null;
      attendancePolicyId?: string | null;
      isActive?: boolean;
    },
  ) {
    if (!this.rbac.canAccessDepartment(user, 'departments.edit', id)) {
      throw new ForbiddenException('Access denied to modify this department');
    }
    const existing = await this.prisma.department.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) throw new NotFoundException('Department not found');

    const updated = await this.prisma.department.update({
      where: { id },
      data: dto,
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'DEPARTMENT_UPDATED',
      module: 'departments',
      entityType: 'Department',
      entityId: id,
      beforeData: existing,
      afterData: updated,
    });

    return updated;
  }

  async deactivate(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.department.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) throw new NotFoundException('Department not found');

    const updated = await this.prisma.department.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'DEPARTMENT_DEACTIVATED',
      module: 'departments',
      entityType: 'Department',
      entityId: id,
      beforeData: existing,
    });

    return updated;
  }
}

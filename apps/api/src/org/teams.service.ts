import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RbacResolverService } from '../rbac/rbac-resolver.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';

@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacResolverService,
  ) {}

  async findAll(user: AuthenticatedUser, departmentId?: string) {
    const teams = await this.prisma.team.findMany({
      where: {
        deletedAt: null,
        ...(departmentId ? { departmentId } : {}),
      },
      orderBy: { name: 'asc' },
      include: {
        department: { select: { id: true, name: true, code: true } },
        leaderEmployee: { select: { id: true, fullName: true, employeeCode: true } },
        employees: {
          where: { deletedAt: null },
          select: { id: true, employeeCode: true, fullName: true, designation: true, status: true },
        },
        _count: { select: { employees: { where: { deletedAt: null } } } },
      },
    });
    return teams.filter((t) => this.rbac.canAccessTeam(user, 'teams.read', t.id, t.departmentId));
  }

  async create(
    user: AuthenticatedUser,
    dto: {
      departmentId: string;
      code: string;
      name: string;
      description?: string;
      leaderEmployeeId?: string;
      attendancePolicyId?: string;
    },
  ) {
    if (!this.rbac.canAccessDepartment(user, 'teams.create', dto.departmentId)) {
      throw new ForbiddenException('Not authorized to create teams in this department');
    }

    const dept = await this.prisma.department.findUnique({ where: { id: dto.departmentId } });
    if (!dept || dept.deletedAt || !dept.isActive) {
      throw new BadRequestException('Selected department does not exist or is inactive');
    }

    const code = dto.code.trim().toUpperCase();
    const existingCode = await this.prisma.team.findUnique({ where: { code } });
    if (existingCode) throw new ConflictException('Team with this code already exists');

    const created = await this.prisma.team.create({
      data: {
        departmentId: dto.departmentId,
        code,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        leaderEmployeeId: dto.leaderEmployeeId || null,
        attendancePolicyId: dto.attendancePolicyId || null,
      },
      include: {
        department: { select: { id: true, name: true, code: true } },
        leaderEmployee: { select: { id: true, fullName: true, employeeCode: true } },
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'TEAM_CREATED',
      module: 'teams',
      entityType: 'Team',
      entityId: created.id,
      afterData: created,
    });

    return created;
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    dto: { name?: string; description?: string; leaderEmployeeId?: string | null; isActive?: boolean },
  ) {
    const existing = await this.prisma.team.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) throw new NotFoundException('Team not found');
    if (!this.rbac.canAccessTeam(user, 'teams.edit', id, existing.departmentId)) {
      throw new ForbiddenException('Not authorized to update this team');
    }

    const updated = await this.prisma.team.update({
      where: { id },
      data: dto,
      include: {
        department: { select: { id: true, name: true, code: true } },
        leaderEmployee: { select: { id: true, fullName: true, employeeCode: true } },
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'TEAM_UPDATED',
      module: 'teams',
      entityType: 'Team',
      entityId: id,
      beforeData: existing,
      afterData: updated,
    });
    return updated;
  }

  async deactivate(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.team.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            employees: { where: { deletedAt: null, status: { in: ['ACTIVE', 'PROBATION', 'NOTICE_PERIOD'] } } },
          },
        },
      },
    });
    if (!existing || existing.deletedAt) throw new NotFoundException('Team not found');
    if (!this.rbac.canAccessTeam(user, 'teams.delete', id, existing.departmentId)) {
      throw new ForbiddenException('Not authorized to deactivate this team');
    }
    if (existing._count.employees > 0) {
      throw new BadRequestException(
        `Cannot deactivate team while ${existing._count.employees} active member(s) remain assigned. Transfer them first.`,
      );
    }

    const updated = await this.prisma.team.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'TEAM_DEACTIVATED',
      module: 'teams',
      entityType: 'Team',
      entityId: id,
      beforeData: existing,
    });
    return updated;
  }
}

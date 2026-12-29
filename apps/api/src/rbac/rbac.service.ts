import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PermissionEffect, ScopeType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from './permissions.decorator';

@Injectable()
export class RbacService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listPermissions() {
    return this.prisma.permission.findMany({
      orderBy: [{ module: 'asc' }, { code: 'asc' }],
    });
  }

  listRoles() {
    return this.prisma.role.findMany({
      where: { deletedAt: null },
      orderBy: [{ hierarchy: 'asc' }, { name: 'asc' }],
      include: {
        rolePermissions: { include: { permission: true } },
        _count: { select: { userRoles: true } },
      },
    });
  }

  listUsers() {
    return this.prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { email: 'asc' },
      select: {
        id: true,
        email: true,
        isActive: true,
        employee: { select: { id: true, employeeCode: true, fullName: true, departmentId: true, teamId: true } },
        userRoles: {
          include: {
            role: { select: { id: true, code: true, name: true } },
            department: { select: { id: true, name: true } },
            team: { select: { id: true, name: true } },
          },
        },
        permissionOverrides: {
          include: { permission: { select: { code: true, module: true } } },
        },
      },
    });
  }

  async createRole(
    actor: AuthenticatedUser,
    dto: {
      code: string;
      name: string;
      description?: string;
      hierarchy?: number;
      permissions?: Array<{ permissionCode: string; scopeType?: ScopeType }>;
    },
  ) {
    const code = dto.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (code === 'SUPER_ADMIN') {
      throw new ForbiddenException('Cannot create a duplicate SUPER_ADMIN role');
    }

    const exists = await this.prisma.role.findUnique({ where: { code } });
    if (exists) throw new ConflictException(`Role with code ${code} already exists`);

    const minActorHierarchy = Math.min(...actor.roles.map((r) => r.hierarchy), 100);
    const requestedHierarchy = dto.hierarchy ?? 50;
    if (!actor.isSuperAdmin && requestedHierarchy <= minActorHierarchy) {
      throw new ForbiddenException('Cannot create a role with equal or higher privilege than your own');
    }

    const role = await this.prisma.$transaction(async (tx) => {
      const created = await tx.role.create({
        data: {
          code,
          name: dto.name.trim(),
          description: dto.description,
          hierarchy: requestedHierarchy,
          isSystem: false,
        },
      });

      if (dto.permissions?.length) {
        const permRecords = await tx.permission.findMany({
          where: { code: { in: dto.permissions.map((p) => p.permissionCode) } },
        });
        const permMap = new Map(permRecords.map((p) => [p.code, p.id]));
        for (const p of dto.permissions) {
          const permissionId = permMap.get(p.permissionCode);
          if (!permissionId) continue;
          await tx.rolePermission.create({
            data: {
              roleId: created.id,
              permissionId,
              scopeType: p.scopeType ?? ScopeType.DEPARTMENT,
            },
          });
        }
      }

      await this.audit.log(
        {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'ROLE_CREATED',
          module: 'rbac',
          entityType: 'Role',
          entityId: created.id,
          afterData: created,
        },
        tx,
      );

      return created;
    });

    return this.prisma.role.findUnique({
      where: { id: role.id },
      include: { rolePermissions: { include: { permission: true } } },
    });
  }

  async updateRolePermissions(
    actor: AuthenticatedUser,
    roleId: string,
    permissions: Array<{ permissionCode: string; scopeType?: ScopeType }>,
  ) {
    const role = await this.prisma.role.findUnique({
      where: { id: roleId },
      include: { rolePermissions: { include: { permission: true } } },
    });
    if (!role || role.deletedAt) throw new NotFoundException('Role not found');
    if (role.code === 'SUPER_ADMIN') {
      throw new ForbiddenException('SUPER_ADMIN role permissions cannot be restricted');
    }

    const actorIsMemberOfRole = actor.roles.some((r) => r.code === role.code);
    if (!actor.isSuperAdmin && actorIsMemberOfRole) {
      throw new ForbiddenException('Users cannot elevate or modify permissions of their own role');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId } });
      const permRecords = await tx.permission.findMany({
        where: { code: { in: permissions.map((p) => p.permissionCode) } },
      });
      const permMap = new Map(permRecords.map((p) => [p.code, p.id]));

      for (const p of permissions) {
        const permissionId = permMap.get(p.permissionCode);
        if (!permissionId) continue;
        await tx.rolePermission.create({
          data: {
            roleId,
            permissionId,
            scopeType: p.scopeType ?? ScopeType.DEPARTMENT,
          },
        });
      }

      await this.audit.log(
        {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'ROLE_PERMISSIONS_UPDATED',
          module: 'rbac',
          entityType: 'Role',
          entityId: roleId,
          beforeData: role.rolePermissions.map((rp) => ({ code: rp.permission.code, scopeType: rp.scopeType })),
          afterData: permissions,
        },
        tx,
      );

      return tx.role.findUnique({
        where: { id: roleId },
        include: { rolePermissions: { include: { permission: true } } },
      });
    });

    return updated;
  }

  async deleteRole(actor: AuthenticatedUser, roleId: string) {
    const role = await this.prisma.role.findUnique({
      where: { id: roleId },
      include: { _count: { select: { userRoles: true } } },
    });
    if (!role || role.deletedAt) throw new NotFoundException('Role not found');
    if (role.isSystem) throw new ForbiddenException('System roles cannot be deleted');
    if (role._count.userRoles > 0) {
      throw new BadRequestException('Cannot delete a role that is currently assigned to users');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.role.update({
        where: { id: roleId },
        data: { deletedAt: new Date(), isActive: false },
      });
      await this.audit.log(
        {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'ROLE_DELETED',
          module: 'rbac',
          entityType: 'Role',
          entityId: roleId,
          beforeData: role,
        },
        tx,
      );
    });

    return { deleted: true, roleId };
  }

  async assignRoleToUser(
    actor: AuthenticatedUser,
    dto: {
      userId: string;
      roleId: string;
      scopeType?: ScopeType;
      departmentId?: string | null;
      teamId?: string | null;
    },
  ) {
    if (!actor.isSuperAdmin && actor.id === dto.userId) {
      throw new ForbiddenException('You cannot modify your own role assignments');
    }

    const role = await this.prisma.role.findUnique({ where: { id: dto.roleId } });
    if (!role || role.deletedAt) throw new NotFoundException('Role not found');

    if (!actor.isSuperAdmin && role.code === 'SUPER_ADMIN') {
      throw new ForbiddenException('Only Super Admin can assign the SUPER_ADMIN role');
    }

    const assignment = await this.prisma.userRole.create({
      data: {
        userId: dto.userId,
        roleId: dto.roleId,
        scopeType: dto.scopeType ?? ScopeType.DEPARTMENT,
        departmentId: dto.departmentId ?? null,
        teamId: dto.teamId ?? null,
        assignedById: actor.id,
      },
      include: { role: true, department: true, team: true },
    });

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'USER_ROLE_ASSIGNED',
      module: 'rbac',
      entityType: 'UserRole',
      entityId: assignment.id,
      afterData: dto,
    });

    return assignment;
  }

  async createUserOverride(
    actor: AuthenticatedUser,
    dto: {
      userId: string;
      permissionCode: string;
      effect: PermissionEffect;
      scopeType?: ScopeType;
      departmentId?: string | null;
      teamId?: string | null;
      reason?: string;
      expiresAt?: string;
    },
  ) {
    if (!actor.isSuperAdmin && actor.id === dto.userId) {
      throw new ForbiddenException('You cannot grant yourself permission exceptions');
    }

    const permission = await this.prisma.permission.findUnique({
      where: { code: dto.permissionCode },
    });
    if (!permission) throw new NotFoundException('Permission code not found');

    const override = await this.prisma.userPermissionOverride.create({
      data: {
        userId: dto.userId,
        permissionId: permission.id,
        effect: dto.effect,
        scopeType: dto.scopeType ?? ScopeType.DEPARTMENT,
        departmentId: dto.departmentId ?? null,
        teamId: dto.teamId ?? null,
        reason: dto.reason,
        grantedById: actor.id,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
      include: { permission: true },
    });

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'USER_PERMISSION_OVERRIDE_CREATED',
      module: 'rbac',
      entityType: 'UserPermissionOverride',
      entityId: override.id,
      afterData: dto,
      reason: dto.reason,
    });

    return override;
  }
}

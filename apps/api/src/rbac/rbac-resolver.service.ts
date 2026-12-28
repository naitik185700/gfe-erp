import { Injectable } from '@nestjs/common';
import { PermissionEffect, ScopeType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from './permissions.decorator';

@Injectable()
export class RbacResolverService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveUserContext(userId: string): Promise<AuthenticatedUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        employee: { select: { id: true, departmentId: true, teamId: true } },
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
          },
        },
        permissionOverrides: {
          where: {
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          include: { permission: true },
        },
      },
    });

    if (!user || !user.isActive || user.deletedAt) return null;

    const permissions: AuthenticatedUser['permissions'] = {};
    const roles: AuthenticatedUser['roles'] = [];
    let isSuperAdmin = false;

    for (const ur of user.userRoles) {
      if (!ur.role.isActive || ur.role.deletedAt) continue;
      if (ur.role.code === 'SUPER_ADMIN') {
        isSuperAdmin = true;
      }
      roles.push({
        code: ur.role.code,
        hierarchy: ur.role.hierarchy,
        scopeType: ur.scopeType,
        departmentId: ur.departmentId,
        teamId: ur.teamId,
      });

      for (const rp of ur.role.rolePermissions) {
        const code = rp.permission.code;
        if (!permissions[code]) {
          permissions[code] = { scopes: [], denied: false };
        }
        // Effective scope is the narrower of role-permission scope and user-role assignment scope
        const effectiveScope =
          ur.scopeType === ScopeType.GLOBAL ? rp.scopeType : ur.scopeType;
        permissions[code].scopes.push({
          scopeType: effectiveScope,
          departmentId: ur.departmentId ?? user.employee?.departmentId ?? null,
          teamId: ur.teamId ?? user.employee?.teamId ?? null,
        });
      }
    }

    // Apply explicit user-level ALLOW/DENY exceptions (DENY always wins unless Super Admin)
    for (const ov of user.permissionOverrides) {
      const code = ov.permission.code;
      if (!permissions[code]) {
        permissions[code] = { scopes: [], denied: false };
      }
      if (ov.effect === PermissionEffect.DENY) {
        permissions[code].denied = true;
      } else {
        permissions[code].scopes.push({
          scopeType: ov.scopeType,
          departmentId: ov.departmentId ?? user.employee?.departmentId ?? null,
          teamId: ov.teamId ?? user.employee?.teamId ?? null,
        });
      }
    }

    return {
      id: user.id,
      email: user.email,
      employeeId: user.employee?.id ?? null,
      departmentId: user.employee?.departmentId ?? null,
      teamId: user.employee?.teamId ?? null,
      roles,
      permissions,
      isSuperAdmin,
    };
  }

  hasPermission(user: AuthenticatedUser, permissionCode: string): boolean {
    if (user.isSuperAdmin) return true;
    const entry = user.permissions[permissionCode];
    if (!entry || entry.denied) return false;
    return entry.scopes.length > 0;
  }

  canAccessDepartment(user: AuthenticatedUser, permissionCode: string, departmentId?: string | null): boolean {
    if (user.isSuperAdmin) return true;
    const entry = user.permissions[permissionCode];
    if (!entry || entry.denied) return false;
    return entry.scopes.some((s) => {
      if (s.scopeType === ScopeType.GLOBAL || s.scopeType === ScopeType.OFFICE) return true;
      if (s.scopeType === ScopeType.DEPARTMENT) return Boolean(departmentId && s.departmentId === departmentId);
      return false;
    });
  }

  canAccessTeam(user: AuthenticatedUser, permissionCode: string, teamId?: string | null, departmentId?: string | null): boolean {
    if (user.isSuperAdmin) return true;
    const entry = user.permissions[permissionCode];
    if (!entry || entry.denied) return false;
    return entry.scopes.some((s) => {
      if (s.scopeType === ScopeType.GLOBAL || s.scopeType === ScopeType.OFFICE) return true;
      if (s.scopeType === ScopeType.DEPARTMENT) return Boolean(departmentId && s.departmentId === departmentId);
      if (s.scopeType === ScopeType.TEAM) return Boolean(teamId && s.teamId === teamId);
      return false;
    });
  }

  canAccessEmployee(
    user: AuthenticatedUser,
    permissionCode: string,
    target: { id: string; departmentId?: string | null; teamId?: string | null },
  ): boolean {
    if (user.isSuperAdmin) return true;
    const entry = user.permissions[permissionCode];
    if (!entry || entry.denied) return false;
    return entry.scopes.some((s) => {
      if (s.scopeType === ScopeType.GLOBAL || s.scopeType === ScopeType.OFFICE) return true;
      if (s.scopeType === ScopeType.DEPARTMENT) return Boolean(target.departmentId && s.departmentId === target.departmentId);
      if (s.scopeType === ScopeType.TEAM) return Boolean(target.teamId && s.teamId === target.teamId);
      if (s.scopeType === ScopeType.SELF) return user.employeeId === target.id;
      return false;
    });
  }
}

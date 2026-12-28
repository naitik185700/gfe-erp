import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';

export const PERMISSIONS_KEY = 'gfe_required_permissions';
export const RequirePermissions = (...permissions: string[]) => SetMetadata(PERMISSIONS_KEY, permissions);

export interface AuthenticatedUser {
  id: string;
  email: string;
  employeeId: string | null;
  departmentId: string | null;
  teamId: string | null;
  roles: Array<{ code: string; hierarchy: number; scopeType: string; departmentId: string | null; teamId: string | null }>;
  permissions: Record<string, { scopes: Array<{ scopeType: string; departmentId: string | null; teamId: string | null }>; denied: boolean }>;
  isSuperAdmin: boolean;
}

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
  const request = ctx.switchToHttp().getRequest();
  return request.user;
});

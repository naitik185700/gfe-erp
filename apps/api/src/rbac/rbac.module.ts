import { Global, Module } from '@nestjs/common';
import { RbacResolverService } from './rbac-resolver.service';
import { PermissionsGuard } from './permissions.guard';
import { RbacService } from './rbac.service';
import { RbacController } from './rbac.controller';

@Global()
@Module({
  controllers: [RbacController],
  providers: [RbacResolverService, PermissionsGuard, RbacService],
  exports: [RbacResolverService, PermissionsGuard],
})
export class RbacModule {}

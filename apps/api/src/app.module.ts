import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';
import { AuditModule } from './audit/audit.module';
import { RbacModule } from './rbac/rbac.module';
import { AuthModule } from './auth/auth.module';
import { OrgModule } from './org/org.module';
import { AttendanceModule } from './attendance/attendance.module';
import { BreaksModule } from './breaks/breaks.module';
import { WfhModule } from './wfh/wfh.module';
import { NetworkModule } from './network/network.module';
import { ActivityModule } from './activity/activity.module';
import { PayrollModule } from './payroll/payroll.module';
import { LeaveModule } from './leave/leave.module';
import { PoliciesModule } from './policies/policies.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { RealtimeModule } from './realtime/realtime.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { ChatModule } from './chat/chat.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([
      {
        ttl: parseInt(process.env.RATE_LIMIT_TTL_MS || '60000', 10),
        limit: parseInt(process.env.RATE_LIMIT_MAX || '120', 10),
      },
    ]),
    PrismaModule,
    CommonModule,
    AuditModule,
    RbacModule,
    AuthModule,
    OrgModule,
    AttendanceModule,
    BreaksModule,
    WfhModule,
    NetworkModule,
    ActivityModule,
    PayrollModule,
    LeaveModule,
    PoliciesModule,
    DashboardModule,
    RealtimeModule,
    NotificationsModule,
    AnnouncementsModule,
    ChatModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}

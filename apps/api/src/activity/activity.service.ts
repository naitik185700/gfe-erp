import { BadRequestException, Injectable } from '@nestjs/common';
import { ActivityState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../rbac/permissions.decorator';
import { toWorkDate } from '../attendance/attendance.service';

/**
 * Transparent, privacy-respecting Employee Activity Monitoring.
 * Explicitly NEVER captures keystrokes, passwords, prompts, clipboard, or screenshots.
 */
@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  async reportHeartbeat(
    user: AuthenticatedUser,
    dto: {
      state: ActivityState;
      durationSecs: number;
      appName?: string;
      deviceId?: string;
    },
  ) {
    if (!user.employeeId) throw new BadRequestException('Employee profile required');
    const workDate = toWorkDate(new Date());
    const now = new Date();
    const safeDuration = Math.max(0, Math.min(dto.durationSecs, 3600));

    const session = await this.prisma.activitySession.create({
      data: {
        employeeId: user.employeeId,
        workDate,
        state: dto.state,
        startedAt: new Date(now.getTime() - safeDuration * 1000),
        endedAt: now,
        durationSecs: safeDuration,
        deviceId: dto.deviceId ?? null,
      },
    });

    if (dto.appName) {
      const policy = await this.prisma.attendancePolicyVersion.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
      });
      const approved = (policy?.approvedApps ?? []).some((a) =>
        dto.appName!.toLowerCase().includes(a.toLowerCase()),
      );
      await this.prisma.applicationUsageSummary.upsert({
        where: {
          employeeId_workDate_appName: {
            employeeId: user.employeeId,
            workDate,
            appName: dto.appName.slice(0, 80),
          },
        },
        update: { durationSecs: { increment: safeDuration }, isApproved: approved },
        create: {
          employeeId: user.employeeId,
          workDate,
          appName: dto.appName.slice(0, 80),
          isApproved: approved,
          durationSecs: safeDuration,
        },
      });
    }

    return session;
  }

  async getSummary(dateStr?: string) {
    const workDate = toWorkDate(dateStr ? new Date(dateStr) : new Date());
    const [sessions, apps] = await Promise.all([
      this.prisma.activitySession.findMany({
        where: { workDate },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, department: { select: { name: true } } } },
        },
      }),
      this.prisma.applicationUsageSummary.findMany({
        where: { workDate },
        orderBy: { durationSecs: 'desc' },
        take: 50,
      }),
    ]);

    return {
      workDate: workDate.toISOString(),
      privacyNotice:
        'Monitoring tracks only aggregate work/idle state and approved app category durations. No keystrokes, typed text, clipboard, prompts, or continuous screenshots are ever captured.',
      sessions,
      apps,
    };
  }
}

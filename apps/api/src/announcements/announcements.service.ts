import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AuthenticatedUser } from '../rbac/permissions.decorator';

@Injectable()
export class AnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private canManageAnnouncements(user: AuthenticatedUser): boolean {
    if (user.isSuperAdmin) return true;
    return user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code));
  }

  list() {
    return this.prisma.announcement.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async create(
    user: AuthenticatedUser,
    dto: { title: string; message: string; priority?: 'NORMAL' | 'IMPORTANT' | 'URGENT' },
  ) {
    if (!this.canManageAnnouncements(user)) {
      throw new ForbiddenException('Only Super Admin or HR can publish company announcements.');
    }

    const priority = dto.priority ?? 'NORMAL';
    const created = await this.prisma.announcement.create({
      data: {
        title: dto.title.trim(),
        message: dto.message.trim(),
        priority,
        createdById: user.id,
        createdByEmail: user.email,
      },
    });

    // Notify all active users in DB
    const activeUsers = await this.prisma.user.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (activeUsers.length > 0) {
      await this.prisma.notification.createMany({
        data: activeUsers.map((u) => ({
          userId: u.id,
          title: priority === 'URGENT' ? `[URGENT] ${created.title}` : created.title,
          message: created.message,
          type: priority === 'URGENT' ? 'ALERT' : 'INFO',
          link: '/announcements',
        })),
      });
    }

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'ANNOUNCEMENT_PUBLISHED',
      module: 'announcements',
      entityType: 'Announcement',
      entityId: created.id,
      afterData: { title: created.title, priority, recipients: activeUsers.length },
    });

    // Real-time Socket.IO push to all connected mobile/desktop clients (triggers notification + sound!)
    this.realtime.broadcast('announcement:created', created);

    return { ...created, notifiedCount: activeUsers.length };
  }

  async remove(user: AuthenticatedUser, id: string) {
    if (!this.canManageAnnouncements(user)) {
      throw new ForbiddenException('Only Super Admin or HR can delete announcements.');
    }
    const existing = await this.prisma.announcement.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Announcement not found');

    await this.prisma.announcement.delete({ where: { id } });
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'ANNOUNCEMENT_DELETED',
      module: 'announcements',
      entityType: 'Announcement',
      entityId: id,
      beforeData: { title: existing.title },
    });
    return { deleted: true, id };
  }
}

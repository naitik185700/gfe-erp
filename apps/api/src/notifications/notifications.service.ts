import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(params: {
    userId: string;
    title: string;
    message: string;
    type?: string;
    link?: string;
  }) {
    return this.prisma.notification.create({
      data: {
        userId: params.userId,
        title: params.title,
        message: params.message,
        type: params.type ?? 'INFO',
        link: params.link ?? null,
      },
    });
  }

  async notifyAdminsAndHr(params: {
    title: string;
    message: string;
    type?: string;
    link?: string;
  }) {
    const users = await this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        userRoles: {
          some: {
            role: { code: { in: ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'] } },
          },
        },
      },
      select: { id: true },
    });
    if (!users.length) return [];
    return this.prisma.notification.createMany({
      data: users.map((u) => ({
        userId: u.id,
        title: params.title,
        message: params.message,
        type: params.type ?? 'APPROVAL',
        link: params.link ?? null,
      })),
    });
  }

  async listForUser(userId: string, limit = 30) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: Math.min(limit, 100),
      }),
      this.prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);
    return { items, unreadCount };
  }

  async markRead(userId: string, id: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }
}

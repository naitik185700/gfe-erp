import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AuthenticatedUser } from '../rbac/permissions.decorator';

const USER_SUMMARY_SELECT = {
  id: true,
  email: true,
  employee: {
    select: {
      employeeCode: true,
      fullName: true,
      designation: true,
      department: { select: { name: true } },
    },
  },
} as const;

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private isHrOrSuperAdmin(user: AuthenticatedUser): boolean {
    if (user.isSuperAdmin) return true;
    return user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code));
  }

  async getDirectory(user: AuthenticatedUser) {
    const users = await this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        id: { not: user.id },
      },
      orderBy: { email: 'asc' },
      select: USER_SUMMARY_SELECT,
    });
    return users.map((u) => ({
      userId: u.id,
      email: u.email,
      fullName: u.employee?.fullName || u.email,
      employeeCode: u.employee?.employeeCode || '',
      designation: u.employee?.designation || 'Team Member',
      department: u.employee?.department?.name || 'Unassigned',
    }));
  }

  async listMyThreads(user: AuthenticatedUser) {
    const threads = await this.prisma.chatThread.findMany({
      where: {
        OR: [{ requesterId: user.id }, { recipientId: user.id }],
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        requester: { select: USER_SUMMARY_SELECT },
        recipient: { select: USER_SUMMARY_SELECT },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, senderId: true, content: true, isRead: true, createdAt: true },
        },
        _count: {
          select: {
            messages: {
              where: { senderId: { not: user.id }, isRead: false },
            },
          },
        },
      },
    });

    return threads.map((t) => ({
      id: t.id,
      status: t.status,
      requesterId: t.requesterId,
      recipientId: t.recipientId,
      requester: {
        userId: t.requester.id,
        email: t.requester.email,
        fullName: t.requester.employee?.fullName || t.requester.email,
        employeeCode: t.requester.employee?.employeeCode || '',
        department: t.requester.employee?.department?.name || 'Unassigned',
      },
      recipient: {
        userId: t.recipient.id,
        email: t.recipient.email,
        fullName: t.recipient.employee?.fullName || t.recipient.email,
        employeeCode: t.recipient.employee?.employeeCode || '',
        department: t.recipient.employee?.department?.name || 'Unassigned',
      },
      latestMessage: t.messages[0] ?? null,
      unreadCount: t._count.messages,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));
  }

  async sendRequest(
    user: AuthenticatedUser,
    dto: { recipientUserId: string; initialMessage?: string },
  ) {
    if (!dto.recipientUserId || dto.recipientUserId === user.id) {
      throw new BadRequestException('Please select another employee to send a message request.');
    }

    const recipient = await this.prisma.user.findUnique({
      where: { id: dto.recipientUserId },
      select: USER_SUMMARY_SELECT,
    });
    if (!recipient) throw new NotFoundException('Recipient user not found');

    const existing = await this.prisma.chatThread.findFirst({
      where: {
        OR: [
          { requesterId: user.id, recipientId: dto.recipientUserId },
          { requesterId: dto.recipientUserId, recipientId: user.id },
        ],
      },
    });

    if (existing) {
      if (existing.status === ApprovalStatus.PENDING) {
        throw new ConflictException('A message request is already pending between you and this employee.');
      }
      if (existing.status === ApprovalStatus.APPROVED) {
        throw new ConflictException('Chat is already approved with this employee.');
      }
      // Allow re-requesting if previously rejected
      const reopened = await this.prisma.chatThread.update({
        where: { id: existing.id },
        data: { requesterId: user.id, recipientId: dto.recipientUserId, status: ApprovalStatus.PENDING },
      });
      this.realtime.broadcast('chat:updated', { threadId: reopened.id, status: reopened.status });
      return reopened;
    }

    const senderProfile = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true, employee: { select: { fullName: true } } },
    });
    const senderName = senderProfile?.employee?.fullName || user.email;

    const thread = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chatThread.create({
        data: {
          requesterId: user.id,
          recipientId: dto.recipientUserId,
          status: ApprovalStatus.PENDING,
        },
      });
      if (dto.initialMessage?.trim()) {
        await tx.chatMessage.create({
          data: {
            threadId: created.id,
            senderId: user.id,
            content: dto.initialMessage.trim(),
          },
        });
      }
      await tx.notification.create({
        data: {
          userId: dto.recipientUserId,
          title: `Message Request from ${senderName}`,
          message: dto.initialMessage?.trim()
            ? `"${dto.initialMessage.trim().slice(0, 80)}"`
            : `${senderName} wants to start a chat with you.`,
          type: 'INFO',
          link: '/messages',
        },
      });
      return created;
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'CHAT_REQUEST_SENT',
      module: 'chat',
      entityType: 'ChatThread',
      entityId: thread.id,
      afterData: { recipientUserId: dto.recipientUserId },
    });

    this.realtime.broadcast('chat:updated', { threadId: thread.id, status: thread.status });
    return thread;
  }

  async respondToRequest(
    user: AuthenticatedUser,
    threadId: string,
    decision: 'APPROVED' | 'REJECTED',
  ) {
    const thread = await this.prisma.chatThread.findUnique({
      where: { id: threadId },
      include: { recipient: { select: USER_SUMMARY_SELECT } },
    });
    if (!thread) throw new NotFoundException('Message request not found');
    if (thread.recipientId !== user.id) {
      throw new ForbiddenException('Only the recipient can accept or reject this message request.');
    }
    if (thread.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`This request has already been ${thread.status.toLowerCase()}.`);
    }

    const updated = await this.prisma.chatThread.update({
      where: { id: threadId },
      data: {
        status: decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
      },
    });

    const recipientName = thread.recipient.employee?.fullName || user.email;
    await this.prisma.notification.create({
      data: {
        userId: thread.requesterId,
        title: decision === 'APPROVED' ? 'Message Request Accepted' : 'Message Request Declined',
        message:
          decision === 'APPROVED'
            ? `${recipientName} accepted your chat request. You can message each other now.`
            : `${recipientName} declined your chat request.`,
        type: 'INFO',
        link: '/messages',
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: `CHAT_REQUEST_${decision}`,
      module: 'chat',
      entityType: 'ChatThread',
      entityId: thread.id,
    });

    this.realtime.broadcast('chat:updated', { threadId: thread.id, status: updated.status });
    return updated;
  }

  async getMessages(user: AuthenticatedUser, threadId: string) {
    const thread = await this.prisma.chatThread.findUnique({
      where: { id: threadId },
      include: {
        requester: { select: USER_SUMMARY_SELECT },
        recipient: { select: USER_SUMMARY_SELECT },
      },
    });
    if (!thread) throw new NotFoundException('Chat thread not found');

    const isParticipant = thread.requesterId === user.id || thread.recipientId === user.id;
    const isMonitor = this.isHrOrSuperAdmin(user);
    if (!isParticipant && !isMonitor) {
      throw new ForbiddenException('You are not authorized to view this conversation.');
    }

    // Mark incoming messages read ONLY when opened by a participant (never alter read state during silent HR monitoring)
    if (isParticipant) {
      await this.prisma.chatMessage.updateMany({
        where: { threadId, senderId: { not: user.id }, isRead: false },
        data: { isRead: true },
      });
    }

    const messages = await this.prisma.chatMessage.findMany({
      where: { threadId },
      orderBy: { createdAt: 'asc' },
      take: 200,
      include: {
        sender: { select: USER_SUMMARY_SELECT },
      },
    });

    return {
      thread: {
        id: thread.id,
        status: thread.status,
        requesterId: thread.requesterId,
        recipientId: thread.recipientId,
        isParticipant,
        isMonitorView: !isParticipant && isMonitor,
        requesterName: thread.requester.employee?.fullName || thread.requester.email,
        recipientName: thread.recipient.employee?.fullName || thread.recipient.email,
      },
      messages: messages.map((m) => ({
        id: m.id,
        threadId: m.threadId,
        senderId: m.senderId,
        senderName: m.sender.employee?.fullName || m.sender.email,
        content: m.content,
        isRead: m.isRead,
        createdAt: m.createdAt,
      })),
    };
  }

  async sendMessage(user: AuthenticatedUser, threadId: string, content: string) {
    const trimmed = content?.trim();
    if (!trimmed) throw new BadRequestException('Message cannot be empty.');
    if (trimmed.length > 2000) throw new BadRequestException('Message must be 2000 characters or fewer.');

    const thread = await this.prisma.chatThread.findUnique({ where: { id: threadId } });
    if (!thread) throw new NotFoundException('Chat thread not found');

    const isParticipant = thread.requesterId === user.id || thread.recipientId === user.id;
    if (!isParticipant) {
      throw new ForbiddenException('Only chat participants can send messages in this conversation.');
    }
    if (thread.status !== ApprovalStatus.APPROVED) {
      throw new ForbiddenException('You can only chat after the message request has been accepted.');
    }

    const otherUserId = thread.requesterId === user.id ? thread.recipientId : thread.requesterId;
    const senderProfile = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true, employee: { select: { fullName: true } } },
    });
    const senderName = senderProfile?.employee?.fullName || user.email;

    const msg = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chatMessage.create({
        data: { threadId, senderId: user.id, content: trimmed },
      });
      await tx.chatThread.update({
        where: { id: threadId },
        data: { updatedAt: new Date() },
      });
      await tx.notification.create({
        data: {
          userId: otherUserId,
          title: `New message from ${senderName}`,
          message: trimmed.slice(0, 100),
          type: 'INFO',
          link: '/messages',
        },
      });
      return created;
    });

    const payload = {
      id: msg.id,
      threadId: msg.threadId,
      senderId: msg.senderId,
      senderName,
      content: msg.content,
      isRead: msg.isRead,
      createdAt: msg.createdAt,
    };

    this.realtime.broadcast('chat:message', payload);
    return payload;
  }

  async monitorAllThreads(user: AuthenticatedUser) {
    if (!this.isHrOrSuperAdmin(user)) {
      throw new ForbiddenException('Only HR and Super Admin can monitor employee conversations.');
    }

    const threads = await this.prisma.chatThread.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 200,
      include: {
        requester: { select: USER_SUMMARY_SELECT },
        recipient: { select: USER_SUMMARY_SELECT },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, senderId: true, content: true, createdAt: true },
        },
        _count: { select: { messages: true } },
      },
    });

    return threads.map((t) => ({
      id: t.id,
      status: t.status,
      requester: {
        userId: t.requester.id,
        email: t.requester.email,
        fullName: t.requester.employee?.fullName || t.requester.email,
        employeeCode: t.requester.employee?.employeeCode || '',
        department: t.requester.employee?.department?.name || 'Unassigned',
      },
      recipient: {
        userId: t.recipient.id,
        email: t.recipient.email,
        fullName: t.recipient.employee?.fullName || t.recipient.email,
        employeeCode: t.recipient.employee?.employeeCode || '',
        department: t.recipient.employee?.department?.name || 'Unassigned',
      },
      messageCount: t._count.messages,
      latestMessage: t.messages[0] ?? null,
      updatedAt: t.updatedAt,
    }));
  }
}

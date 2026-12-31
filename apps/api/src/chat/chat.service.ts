import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus } from '@prisma/client';
import * as fs from 'fs/promises';
import * as path from 'path';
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

  private mapUser(u: {
    id: string;
    email: string;
    employee?: {
      employeeCode: string;
      fullName: string;
      designation?: string | null;
      department?: { name: string } | null;
    } | null;
  }) {
    return {
      userId: u.id,
      email: u.email,
      fullName: u.employee?.fullName || u.email,
      employeeCode: u.employee?.employeeCode || '',
      designation: u.employee?.designation || 'Team Member',
      department: u.employee?.department?.name || 'Unassigned',
    };
  }

  async getDirectory(user: AuthenticatedUser) {
    const users = await this.prisma.user.findMany({
      where: { isActive: true, deletedAt: null, id: { not: user.id } },
      orderBy: { email: 'asc' },
      select: USER_SUMMARY_SELECT,
    });
    return users.map((u) => this.mapUser(u));
  }

  /**
   * Public work profile view for colleagues — strictly excludes personal info
   * (no mobile number, home address, emergency contact, salary, bank, tax, or login IP).
   */
  async getColleagueProfile(targetUserId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        isActive: true,
        employee: {
          select: {
            employeeCode: true,
            fullName: true,
            designation: true,
            status: true,
            employmentType: true,
            department: { select: { name: true } },
            team: { select: { name: true } },
            office: { select: { name: true, city: true } },
            shiftSchedule: { select: { officeStartTime: true, officeEndTime: true } },
          },
        },
      },
    });
    if (!user || !user.isActive) {
      throw new NotFoundException('Colleague profile not found');
    }

    return {
      userId: user.id,
      fullName: user.employee?.fullName || 'Team Member',
      employeeCode: user.employee?.employeeCode || '',
      designation: user.employee?.designation || 'Team Member',
      status: user.employee?.status || 'ACTIVE',
      employmentType: user.employee?.employmentType || 'FULL_TIME',
      department: user.employee?.department?.name || 'Unassigned',
      team: user.employee?.team?.name || 'Unassigned',
      office: user.employee?.office
        ? `${user.employee.office.name}${user.employee.office.city ? ` (${user.employee.office.city})` : ''}`
        : '—',
      shift: user.employee?.shiftSchedule
        ? `${user.employee.shiftSchedule.officeStartTime} – ${user.employee.shiftSchedule.officeEndTime} IST`
        : '10:30 AM – 6:00 PM IST',
    };
  }

  async getColleaguePhoto(targetUserId: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    const safeId = targetUserId.replace(/[^a-zA-Z0-9_-]/g, '');
    const baseDir = path.resolve(process.env.LOCAL_STORAGE_DIR || './storage/uploads', 'profile-photos');
    const filePath = path.join(baseDir, `${safeId}.img`);
    if (!filePath.startsWith(baseDir)) return null;
    try {
      const buffer = await fs.readFile(filePath);
      const contentType = (await fs.readFile(`${filePath}.meta`, 'utf8').catch(() => 'image/jpeg')).trim();
      return { buffer, contentType };
    } catch {
      return null;
    }
  }

  async listMyThreads(user: AuthenticatedUser) {
    const threads = await this.prisma.chatThread.findMany({
      where: {
        OR: [
          { requesterId: user.id },
          { recipientId: user.id },
          { members: { some: { userId: user.id } } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        requester: { select: USER_SUMMARY_SELECT },
        recipient: { select: USER_SUMMARY_SELECT },
        groupAdmin: { select: USER_SUMMARY_SELECT },
        members: { include: { user: { select: USER_SUMMARY_SELECT } } },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, senderId: true, content: true, isRead: true, createdAt: true },
        },
        _count: {
          select: {
            messages: { where: { senderId: { not: user.id }, isRead: false } },
          },
        },
      },
    });

    return threads.map((t) => ({
      id: t.id,
      isGroup: t.isGroup,
      groupName: t.groupName,
      groupAdmin: t.groupAdmin ? this.mapUser(t.groupAdmin) : null,
      status: t.status,
      requesterId: t.requesterId,
      recipientId: t.recipientId,
      requester: t.requester ? this.mapUser(t.requester) : null,
      recipient: t.recipient ? this.mapUser(t.recipient) : null,
      members: t.members.map((m) => ({
        ...this.mapUser(m.user),
        role: m.role,
      })),
      latestMessage: t.messages[0] ?? null,
      unreadCount: t._count.messages,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));
  }

  async createGroup(
    user: AuthenticatedUser,
    dto: { groupName: string; memberUserIds: string[] },
  ) {
    const name = dto.groupName?.trim();
    if (!name || name.length < 2) {
      throw new BadRequestException('Please enter a valid group name (at least 2 characters).');
    }

    const uniqueMemberIds = Array.from(
      new Set((dto.memberUserIds || []).filter((id) => id && id !== user.id)),
    );
    if (uniqueMemberIds.length === 0) {
      throw new BadRequestException('Please select at least 1 colleague to create a group.');
    }

    const validMembers = await this.prisma.user.findMany({
      where: { id: { in: uniqueMemberIds }, isActive: true, deletedAt: null },
      select: { id: true },
    });
    if (validMembers.length === 0) {
      throw new BadRequestException('No valid active employees selected.');
    }

    const thread = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chatThread.create({
        data: {
          isGroup: true,
          groupName: name,
          groupAdminId: user.id,
          status: ApprovalStatus.APPROVED,
        },
      });

      await tx.chatMember.createMany({
        data: [
          { threadId: created.id, userId: user.id, role: 'ADMIN' },
          ...validMembers.map((m) => ({ threadId: created.id, userId: m.id, role: 'MEMBER' })),
        ],
      });

      await tx.notification.createMany({
        data: validMembers.map((m) => ({
          userId: m.id,
          title: `Added to Group: ${name}`,
          message: `You were added to the "${name}" group chat.`,
          type: 'INFO',
          link: '/messages',
        })),
      });

      return created;
    });

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'CHAT_GROUP_CREATED',
      module: 'chat',
      entityType: 'ChatThread',
      entityId: thread.id,
      afterData: {
        groupName: name,
        groupAdminId: user.id,
        memberCount: validMembers.length + 1,
      },
    });

    this.realtime.broadcast('chat:updated', { threadId: thread.id, isGroup: true });
    return thread;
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
        isGroup: false,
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
          isGroup: false,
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
    if (!thread || thread.isGroup) throw new NotFoundException('Message request not found');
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

    const recipientName = thread.recipient?.employee?.fullName || user.email;
    if (thread.requesterId) {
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
    }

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
        groupAdmin: { select: USER_SUMMARY_SELECT },
        members: { include: { user: { select: USER_SUMMARY_SELECT } } },
      },
    });
    if (!thread) throw new NotFoundException('Chat thread not found');

    const isParticipant = thread.isGroup
      ? thread.members.some((m) => m.userId === user.id)
      : thread.requesterId === user.id || thread.recipientId === user.id;
    const isMonitor = this.isHrOrSuperAdmin(user);
    if (!isParticipant && !isMonitor) {
      throw new ForbiddenException('You are not authorized to view this conversation.');
    }

    if (isParticipant) {
      await this.prisma.chatMessage.updateMany({
        where: { threadId, senderId: { not: user.id }, isRead: false },
        data: { isRead: true },
      });
    }

    const messages = await this.prisma.chatMessage.findMany({
      where: { threadId },
      orderBy: { createdAt: 'asc' },
      take: 250,
      include: { sender: { select: USER_SUMMARY_SELECT } },
    });

    return {
      thread: {
        id: thread.id,
        isGroup: thread.isGroup,
        groupName: thread.groupName,
        groupAdmin: thread.groupAdmin ? this.mapUser(thread.groupAdmin) : null,
        members: thread.members.map((m) => ({
          ...this.mapUser(m.user),
          role: m.role,
        })),
        status: thread.status,
        requesterId: thread.requesterId,
        recipientId: thread.recipientId,
        isParticipant,
        isMonitorView: !isParticipant && isMonitor,
        requesterName: thread.requester ? this.mapUser(thread.requester).fullName : null,
        recipientName: thread.recipient ? this.mapUser(thread.recipient).fullName : null,
      },
      messages: messages.map((m) => ({
        id: m.id,
        threadId: m.threadId,
        senderId: m.senderId,
        senderName: this.mapUser(m.sender).fullName,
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

    const thread = await this.prisma.chatThread.findUnique({
      where: { id: threadId },
      include: { members: { select: { userId: true } } },
    });
    if (!thread) throw new NotFoundException('Chat thread not found');

    const isParticipant = thread.isGroup
      ? thread.members.some((m) => m.userId === user.id)
      : thread.requesterId === user.id || thread.recipientId === user.id;
    if (!isParticipant) {
      throw new ForbiddenException('Only chat participants can send messages in this conversation.');
    }
    if (!thread.isGroup && thread.status !== ApprovalStatus.APPROVED) {
      throw new ForbiddenException('You can only chat after the message request has been accepted.');
    }

    const notifyUserIds = thread.isGroup
      ? thread.members.map((m) => m.userId).filter((id) => id !== user.id)
      : [thread.requesterId === user.id ? thread.recipientId : thread.requesterId].filter(
          (id): id is string => Boolean(id),
        );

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
      if (notifyUserIds.length > 0) {
        await tx.notification.createMany({
          data: notifyUserIds.map((uid) => ({
            userId: uid,
            title: thread.isGroup
              ? `${senderName} in ${thread.groupName}`
              : `New message from ${senderName}`,
            message: trimmed.slice(0, 100),
            type: 'INFO',
            link: '/messages',
          })),
        });
      }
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
      recipientUserIds: notifyUserIds,
      title: thread.isGroup
        ? `${senderName} in ${thread.groupName}`
        : `New message from ${senderName}`,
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
        groupAdmin: { select: USER_SUMMARY_SELECT },
        members: { include: { user: { select: USER_SUMMARY_SELECT } } },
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
      isGroup: t.isGroup,
      groupName: t.groupName,
      groupAdmin: t.groupAdmin ? this.mapUser(t.groupAdmin) : null,
      status: t.status,
      requester: t.requester ? this.mapUser(t.requester) : null,
      recipient: t.recipient ? this.mapUser(t.recipient) : null,
      members: t.members.map((m) => ({
        ...this.mapUser(m.user),
        role: m.role,
      })),
      messageCount: t._count.messages,
      latestMessage: t.messages[0] ?? null,
      updatedAt: t.updatedAt,
    }));
  }
}

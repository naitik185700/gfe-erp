import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AttendanceState, NetworkEventType } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { AuditService } from '../audit/audit.service';
import { toWorkDate } from '../attendance/attendance.service';

@Injectable()
export class NetworkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  listNetworks() {
    return this.prisma.officeNetwork.findMany({
      include: {
        office: {
          select: {
            id: true,
            name: true,
            code: true,
            latitude: true,
            longitude: true,
            geofenceRadiusMeters: true,
            requireGeofence: true,
          },
        },
        agents: true,
      },
    });
  }

  async updateOfficeGeofence(
    actorId: string,
    officeId: string,
    dto: { latitude: number; longitude: number; geofenceRadiusMeters: number; requireGeofence: boolean },
  ) {
    const safeRadius = Math.max(5, Math.min(5000, Math.round(dto.geofenceRadiusMeters || 50)));
    const updated = await this.prisma.office.update({
      where: { id: officeId },
      data: {
        latitude: dto.latitude,
        longitude: dto.longitude,
        geofenceRadiusMeters: safeRadius,
        requireGeofence: dto.requireGeofence,
      },
    });
    await this.audit.log({
      actorId,
      action: 'OFFICE_GEOFENCE_UPDATED',
      module: 'network',
      entityType: 'Office',
      entityId: officeId,
      afterData: {
        latitude: dto.latitude,
        longitude: dto.longitude,
        geofenceRadiusMeters: safeRadius,
        requireGeofence: dto.requireGeofence,
      },
    });
    return updated;
  }

  async updateNetworkIps(actorId: string, networkId: string, allowedPublicIps: string[]) {
    const cleaned = Array.from(new Set(allowedPublicIps.map((ip) => ip.trim()).filter(Boolean)));
    const updated = await this.prisma.officeNetwork.update({
      where: { id: networkId },
      data: { allowedPublicIps: cleaned },
    });
    await this.audit.log({
      actorId,
      action: 'OFFICE_NETWORK_IPS_UPDATED',
      module: 'network',
      entityType: 'OfficeNetwork',
      entityId: networkId,
      afterData: { allowedPublicIps: cleaned },
    });
    return updated;
  }

  async registerAgent(actorId: string, dto: { officeId: string; officeNetworkId?: string; name: string }) {
    const agentKey = `gfe_agent_${crypto.randomBytes(12).toString('hex')}`;
    const rawSecret = crypto.randomBytes(32).toString('hex');
    const secretHash = this.crypto.sha256(rawSecret);

    const agent = await this.prisma.networkAgent.create({
      data: {
        officeId: dto.officeId,
        officeNetworkId: dto.officeNetworkId ?? null,
        name: dto.name,
        agentKey,
        secretHash,
        status: 'UNKNOWN',
      },
    });

    await this.audit.log({
      actorId,
      action: 'NETWORK_AGENT_REGISTERED',
      module: 'network',
      entityType: 'NetworkAgent',
      entityId: agent.id,
      afterData: { name: dto.name, agentKey },
    });

    // Return raw secret ONCE on creation
    return { agent: { ...agent, secretHash: undefined }, agentKey, agentSecret: rawSecret };
  }

  listAgents() {
    return this.prisma.networkAgent.findMany({
      select: {
        id: true,
        officeId: true,
        name: true,
        agentKey: true,
        status: true,
        lastHeartbeatAt: true,
        version: true,
        isActive: true,
        createdAt: true,
      },
    });
  }

  async ingestEvent(params: {
    agentKey: string;
    timestamp: string;
    signature: string;
    idempotencyKey: string;
    eventType: NetworkEventType;
    macAddress?: string;
    ipAddress?: string;
    confidence?: number;
    rawPayload?: Record<string, unknown>;
  }) {
    const agent = await this.prisma.networkAgent.findUnique({ where: { agentKey: params.agentKey } });
    if (!agent || !agent.isActive) {
      throw new UnauthorizedException('Invalid or inactive network agent');
    }

    // Replay protection: check timestamp skew
    const eventTime = new Date(params.timestamp);
    if (Number.isNaN(eventTime.getTime())) {
      throw new BadRequestException('Invalid event timestamp');
    }
    const maxSkewMs = parseInt(process.env.NETWORK_EVENT_MAX_SKEW_SECONDS || '300', 10) * 1000;
    if (Math.abs(Date.now() - eventTime.getTime()) > maxSkewMs) {
      throw new UnauthorizedException('Event timestamp outside allowed replay window');
    }

    // Idempotency check
    const existing = await this.prisma.networkEvent.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      return { accepted: true, duplicate: true, eventId: existing.id };
    }

    // Verify HMAC signature (MANDATORY — never allow missing signature bypass)
    if (!params.signature) {
      throw new UnauthorizedException('Missing event HMAC signature');
    }
    const canonical = `${params.agentKey}:${params.timestamp}:${params.idempotencyKey}:${params.eventType}`;
    const expectedSig = this.crypto.hmacSha256(agent.secretHash, canonical);
    if (!this.crypto.timingSafeEqualHex(params.signature, expectedSig)) {
      throw new UnauthorizedException('Invalid event HMAC signature');
    }

    const device = params.macAddress
      ? await this.prisma.employeeDevice.findFirst({
          where: { macAddress: { equals: params.macAddress.trim(), mode: 'insensitive' }, isAuthorized: true, revokedAt: null },
        })
      : null;

    const event = await this.prisma.networkEvent.create({
      data: {
        idempotencyKey: params.idempotencyKey,
        agentId: agent.id,
        deviceId: device?.id ?? null,
        macAddress: params.macAddress?.toLowerCase() ?? null,
        ipAddress: params.ipAddress ?? null,
        eventType: params.eventType,
        confidence: params.confidence ?? 1.0,
        rawPayload: (params.rawPayload ?? {}) as never,
        eventTimestamp: eventTime,
        processed: true,
      },
    });

    // Update agent health status
    const nextAgentStatus =
      params.eventType === NetworkEventType.ROUTER_UNREACHABLE ? 'DEGRADED' : 'ONLINE';
    await this.prisma.networkAgent.update({
      where: { id: agent.id },
      data: { status: nextAgentStatus, lastHeartbeatAt: new Date() },
    });

    // Router outage => NEVER falsely declare employees on break; mark NETWORK_UNKNOWN
    const workDate = toWorkDate(eventTime);
    if (params.eventType === NetworkEventType.ROUTER_UNREACHABLE) {
      await this.prisma.attendanceSession.updateMany({
        where: {
          workDate,
          state: { in: [AttendanceState.WORKING, AttendanceState.PENDING_DISCONNECT] },
          employee: { officeId: agent.officeId },
        },
        data: { state: AttendanceState.NETWORK_UNKNOWN },
      });
    } else if (params.eventType === NetworkEventType.ROUTER_RECOVERED) {
      await this.prisma.attendanceSession.updateMany({
        where: {
          workDate,
          state: AttendanceState.NETWORK_UNKNOWN,
          employee: { officeId: agent.officeId },
        },
        data: { state: AttendanceState.WORKING },
      });
    } else if (device && params.eventType === NetworkEventType.DEVICE_DISCONNECTED) {
      const session = await this.prisma.attendanceSession.findUnique({
        where: { employeeId_workDate: { employeeId: device.employeeId, workDate } },
      });
      // Do not create duplicate break if already on approved break/lunch
      if (session && session.state === AttendanceState.WORKING) {
        await this.prisma.attendanceSession.update({
          where: { id: session.id },
          data: { state: AttendanceState.PENDING_DISCONNECT, pendingDisconnectAt: eventTime },
        });
      }
    } else if (device && params.eventType === NetworkEventType.DEVICE_CONNECTED) {
      const session = await this.prisma.attendanceSession.findUnique({
        where: { employeeId_workDate: { employeeId: device.employeeId, workDate } },
      });
      if (
        session &&
        (session.state === AttendanceState.PENDING_DISCONNECT ||
          session.state === AttendanceState.NETWORK_UNKNOWN)
      ) {
        await this.prisma.attendanceSession.update({
          where: { id: session.id },
          data: { state: AttendanceState.WORKING, pendingDisconnectAt: null },
        });
      }
    }

    return { accepted: true, duplicate: false, eventId: event.id };
  }

  recentEvents(limit = 50) {
    return this.prisma.networkEvent.findMany({
      orderBy: { receivedAt: 'desc' },
      take: Math.min(limit, 200),
      include: {
        agent: { select: { name: true, status: true } },
        device: {
          select: { deviceName: true, employee: { select: { employeeCode: true, fullName: true } } },
        },
      },
    });
  }
}

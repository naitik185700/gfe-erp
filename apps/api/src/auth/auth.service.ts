import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { AuditService } from '../audit/audit.service';
import { RbacResolverService } from '../rbac/rbac-resolver.service';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MINS = 15;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly rbacResolver: RbacResolverService,
  ) {}

  private get accessSecret() {
    return process.env.JWT_ACCESS_SECRET || 'gfe-dev-access-secret-change-in-production';
  }

  private get refreshTtlDays() {
    return parseInt(process.env.JWT_REFRESH_TTL_DAYS || '7', 10);
  }

  async login(
    email: string,
    password: string,
    meta: { ipAddress?: string; userAgent?: string; deviceInfo?: string },
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });

    if (!user || !user.isActive || user.deletedAt) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException('Account temporarily locked due to repeated failed attempts');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil:
            attempts >= MAX_FAILED_ATTEMPTS
              ? new Date(Date.now() + LOCK_DURATION_MINS * 60_000)
              : null,
        },
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: meta.ipAddress ?? null,
      },
    });

    const tokens = await this.issueSessionTokens(user.id, user.email, meta);
    const context = await this.rbacResolver.resolveUserContext(user.id);

    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'LOGIN_SUCCESS',
      module: 'auth',
      entityType: 'User',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { ...tokens, user: context };
  }

  async refresh(refreshToken: string, meta: { ipAddress?: string; userAgent?: string }) {
    const hash = this.crypto.sha256(refreshToken);
    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: hash },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      // Reuse detection: if revoked session token is replayed, revoke all user sessions
      if (session?.revokedAt) {
        await this.prisma.userSession.updateMany({
          where: { userId: session.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      throw new UnauthorizedException('Refresh token invalid or expired');
    }

    if (!session.user.isActive || session.user.deletedAt) {
      throw new UnauthorizedException('Account inactive');
    }

    const tokens = await this.issueSessionTokens(session.userId, session.user.email, meta);
    await this.prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    return tokens;
  }

  async logout(refreshToken: string | undefined, userId?: string) {
    if (refreshToken) {
      const hash = this.crypto.sha256(refreshToken);
      await this.prisma.userSession.updateMany({
        where: { refreshTokenHash: hash },
        data: { revokedAt: new Date() },
      });
    }
    if (userId) {
      await this.audit.log({
        actorId: userId,
        action: 'LOGOUT',
        module: 'auth',
        entityType: 'User',
        entityId: userId,
      });
    }
    return { loggedOut: true };
  }

  async revokeAllSessions(userId: string) {
    await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revokedAll: true };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        userRoles: { include: { role: { select: { code: true, name: true } } } },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            designation: true,
            mobileNumber: true,
            joiningDate: true,
            employmentType: true,
            status: true,
            department: { select: { name: true, code: true } },
            team: { select: { name: true } },
            office: {
              select: {
                name: true,
                city: true,
                latitude: true,
                longitude: true,
                geofenceRadiusMeters: true,
              },
            },
            shiftSchedule: {
              select: {
                name: true,
                officeStartTime: true,
                officeEndTime: true,
              },
            },
          },
        },
      },
    });
    if (!user) throw new UnauthorizedException('User not found');

    const fallbackOffice = !user.employee?.office
      ? await this.prisma.office.findFirst({
          where: { isActive: true },
          select: {
            name: true,
            city: true,
            latitude: true,
            longitude: true,
            geofenceRadiusMeters: true,
          },
        })
      : null;

    const isMonFriOnly = user.email.trim().toLowerCase() === 'hr@guardianfinancialexperts.com';

    // Strictly NO salary, bank, tax, or deduction money fields returned.
    return {
      id: user.id,
      email: user.email,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      workingDays: isMonFriOnly ? 'Monday – Friday' : 'Monday – Saturday',
      roles: user.userRoles.map((ur) => ({ code: ur.role.code, name: ur.role.name })),
      employee: user.employee
        ? {
            ...user.employee,
            office: user.employee.office ?? fallbackOffice,
          }
        : null,
      office: user.employee?.office ?? fallbackOffice,
    };
  }

  async updateProfile(userId: string, dto: { mobileNumber?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, employee: { select: { id: true } } },
    });
    if (!user || !user.employee) {
      throw new ForbiddenException('No employee profile linked to this account');
    }
    if (dto.mobileNumber !== undefined) {
      await this.prisma.employee.update({
        where: { id: user.employee.id },
        data: { mobileNumber: dto.mobileNumber.trim() || null },
      });
    }
    return this.getProfile(userId);
  }

  private getProfilePhotoPath(userId: string): string {
    const safeId = userId.replace(/[^a-zA-Z0-9_-]/g, '');
    const baseDir = path.resolve(process.env.LOCAL_STORAGE_DIR || './storage/uploads', 'profile-photos');
    const fullPath = path.join(baseDir, `${safeId}.img`);
    if (!fullPath.startsWith(baseDir)) {
      throw new BadRequestException('Invalid profile photo path');
    }
    return fullPath;
  }

  async saveProfilePhoto(userId: string, imageBase64: string) {
    const match = imageBase64.match(/^data:(image\/(jpeg|jpg|png|webp));base64,(.+)$/i);
    if (!match) {
      throw new BadRequestException('Please upload a valid JPG, PNG, or WebP image.');
    }
    const contentType = match[1].toLowerCase().replace('image/jpg', 'image/jpeg');
    const buffer = Buffer.from(match[3], 'base64');
    if (buffer.length < 100 || buffer.length > 5 * 1024 * 1024) {
      throw new BadRequestException('Profile photo must be between 1 KB and 5 MB.');
    }

    const filePath = this.getProfilePhotoPath(userId);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, buffer);
    await fs.writeFile(`${filePath}.meta`, contentType);
    return { uploaded: true, sizeBytes: buffer.length, contentType };
  }

  async getProfilePhoto(userId: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    const filePath = this.getProfilePhotoPath(userId);
    try {
      const buffer = await fs.readFile(filePath);
      const contentType = (await fs.readFile(`${filePath}.meta`, 'utf8').catch(() => 'image/jpeg')).trim();
      return { buffer, contentType };
    } catch {
      return null;
    }
  }

  async deleteProfilePhoto(userId: string) {
    const filePath = this.getProfilePhotoPath(userId);
    await fs.unlink(filePath).catch(() => {});
    await fs.unlink(`${filePath}.meta`).catch(() => {});
    return { deleted: true };
  }

  private async issueSessionTokens(
    userId: string,
    email: string,
    meta: { ipAddress?: string; userAgent?: string; deviceInfo?: string },
  ) {
    const accessToken = await this.jwtService.signAsync(
      { sub: userId, email },
      { secret: this.accessSecret, expiresIn: process.env.JWT_ACCESS_TTL || '15m' },
    );

    const rawRefresh = crypto.randomBytes(48).toString('hex');
    const refreshTokenHash = this.crypto.sha256(rawRefresh);
    const expiresAt = new Date(Date.now() + this.refreshTtlDays * 24 * 60 * 60_000);

    await this.prisma.userSession.create({
      data: {
        userId,
        refreshTokenHash,
        deviceInfo: meta.deviceInfo ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        expiresAt,
      },
    });

    return { accessToken, refreshToken: rawRefresh, expiresAt };
  }
}

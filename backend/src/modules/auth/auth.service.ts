import { PrismaClient, Prisma } from '@prisma/client';
import { UnauthorizedError } from '../../common/errors/appError';
import { logger } from '../../config/logger';
import { AuthRepository } from './auth.repository';
import { hashPassword, verifyPassword } from './tokens/argon';
import { signAccessToken } from './tokens/jwt';
import {
  createRefreshToken,
  hashRefreshToken,
  findValidRefreshToken,
  revokeRefreshTokenFamily,
  verifyRefreshToken,
  rotateRefreshToken,
  generateTokenId,
} from './tokens/refresh';
import { randomUUID } from 'node:crypto';
import { env } from '../../config/env';

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    roles: string[];
    permissions: string[];
    mustChangePassword: boolean;
  };
}

export interface RefreshResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    roles: string[];
    permissions: string[];
    mustChangePassword: boolean;
  };
}

export interface AuthUser {
  id: string;
  email: string;
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
}

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly authRepository: AuthRepository,
  ) {}

  async login(email: string, password: string, ipAddress?: string): Promise<LoginResult> {
    const user = await this.authRepository.findUserByEmail(email);

    if (!user) {
      await this.auditLoginAttempt(email, false, ipAddress, 'USER_NOT_FOUND');
      throw new UnauthorizedError('Invalid credentials', 'INVALID_CREDENTIALS');
    }

    if (!user.isActive) {
      await this.auditLoginAttempt(email, false, ipAddress, 'USER_INACTIVE', user.id);
      throw new UnauthorizedError('Account is deactivated', 'ACCOUNT_DEACTIVATED');
    }

    const isValid = await verifyPassword(user.passwordHash, password);

    if (!isValid) {
      await this.auditLoginAttempt(email, false, ipAddress, 'INVALID_PASSWORD', user.id);
      throw new UnauthorizedError('Invalid credentials', 'INVALID_CREDENTIALS');
    }

    await this.authRepository.updateLastLogin(user.id);

    const permissions = await this.getUserPermissions(user.id);
    const familyId = randomUUID();
    const tokenId = generateTokenId();
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    const { token: refreshToken } = await createRefreshToken(this.prisma, user.id, familyId, tokenId, expiresAt);

    const accessToken = await signAccessToken({
      sub: user.id,
      email: user.email,
      roles: user.roles.map((ur) => ur.role.name),
      permissions,
      mustChangePassword: user.mustChangePassword,
    });

    await this.auditLoginAttempt(email, true, ipAddress, 'LOGIN_SUCCESS', user.id);

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        roles: user.roles.map((ur) => ur.role.name),
        permissions,
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  async refresh(ipAddress?: string, refreshToken?: string): Promise<RefreshResult> {
    if (!refreshToken) {
      throw new UnauthorizedError('Refresh token not found', 'REFRESH_TOKEN_MISSING');
    }

    let payload: { sub: string; familyId: string; tokenId: string };

    try {
      payload = await verifyRefreshToken(refreshToken);
    } catch {
      throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
    }

    const tokenHash = hashRefreshToken(refreshToken);
    const storedToken = await findValidRefreshToken(this.prisma, tokenHash);

    if (!storedToken) {
      const revokedToken = await this.prisma.refreshToken.findUnique({
        where: { tokenHash },
      });

      if (revokedToken) {
        await revokeRefreshTokenFamily(this.prisma, revokedToken.tokenFamilyId, undefined, 'REUSE_DETECTED');
        await this.auditEvent('REFRESH_TOKEN_REUSE_DETECTED', 'refresh_token', revokedToken.id, {
          userId: revokedToken.userId,
          familyId: revokedToken.tokenFamilyId,
        }, ipAddress);
        throw new UnauthorizedError('Token reuse detected', 'REFRESH_TOKEN_REUSE_DETECTED');
      }

      throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
    }

    if (storedToken.revokedAt) {
      throw new UnauthorizedError('Token has been revoked', 'TOKEN_REVOKED');
    }

    if (new Date() > storedToken.expiresAt) {
      throw new UnauthorizedError('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
    }

    const userRecord = await this.prisma.user.findUnique({
      where: { id: storedToken.userId },
      select: { email: true },
    });

    if (!userRecord) {
      throw new UnauthorizedError('User not found', 'USER_NOT_FOUND');
    }

    const user = await this.authRepository.findUserByEmail(userRecord.email);
    if (!user || !user.isActive) {
      throw new UnauthorizedError('Account is deactivated', 'ACCOUNT_DEACTIVATED');
    }

    const permissions = await this.getUserPermissions(user.id);
    const newExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    // Keep the same token family across rotation so that reuse of any token in
    // the chain revokes the entire family, including the currently active token.
    const newRefreshToken = await rotateRefreshToken(
      this.prisma,
      storedToken.id,
      storedToken.tokenFamilyId,
      newExpiresAt,
    );

    const accessToken = await signAccessToken({
      sub: user.id,
      email: user.email,
      roles: user.roles.map((ur) => ur.role.name),
      permissions,
      mustChangePassword: user.mustChangePassword,
    });

    await this.auditEvent('TOKEN_REFRESHED', 'refresh_token', storedToken.id, {
      userId: user.id,
      familyId: storedToken.tokenFamilyId,
    }, ipAddress);

    return {
      accessToken,
      refreshToken: newRefreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        roles: user.roles.map((ur) => ur.role.name),
        permissions,
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  async logout(ipAddress?: string, refreshToken?: string): Promise<void> {
    if (refreshToken) {
      const tokenHash = hashRefreshToken(refreshToken);
      const storedToken = await this.prisma.refreshToken.findUnique({
        where: { tokenHash },
      });

      if (storedToken && !storedToken.revokedAt) {
        await revokeRefreshTokenFamily(this.prisma, storedToken.tokenFamilyId, storedToken.id, 'LOGOUT');
        await this.auditEvent('LOGOUT', 'refresh_token', storedToken.id, {
          userId: storedToken.userId,
          familyId: storedToken.tokenFamilyId,
        }, ipAddress);
      }
    }
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    ipAddress?: string,
  ): Promise<void> {
    const userRecord = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });

    if (!userRecord) {
      throw new UnauthorizedError('User not found', 'USER_NOT_FOUND');
    }

    const user = await this.authRepository.findUserByEmail(userRecord.email);

    if (!user) {
      throw new UnauthorizedError('User not found', 'USER_NOT_FOUND');
    }

    const isValid = await verifyPassword(user.passwordHash, currentPassword);
    if (!isValid) {
      await this.auditEvent('PASSWORD_CHANGE_FAILED', 'user', userId, { reason: 'INVALID_CURRENT_PASSWORD' }, ipAddress);
      throw new UnauthorizedError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    const newPasswordHash = await hashPassword(newPassword);
    await this.authRepository.updatePassword(userId, newPasswordHash);
    await this.authRepository.revokeAllRefreshTokens(userId, 'PASSWORD_CHANGED');

    await this.auditEvent('PASSWORD_CHANGED', 'user', userId, {}, ipAddress);
  }

  async getMe(userId: string): Promise<AuthUser> {
    const userRecord = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!userRecord) {
      throw new UnauthorizedError('User not found', 'USER_NOT_FOUND');
    }

    const user = await this.authRepository.findUserByEmail(userRecord.email);

    if (!user) {
      throw new UnauthorizedError('User not found', 'USER_NOT_FOUND');
    }

    if (!user.isActive) {
      throw new UnauthorizedError('Account is deactivated', 'ACCOUNT_DEACTIVATED');
    }

    const permissions = await this.getUserPermissions(user.id);

    return {
      id: user.id,
      email: user.email,
      roles: user.roles.map((ur) => ur.role.name),
      permissions,
      mustChangePassword: user.mustChangePassword,
    };
  }

  private async getUserPermissions(userId: string): Promise<string[]> {
    const userRoles = await this.prisma.userRole.findMany({
      where: { userId },
      include: {
        role: {
          include: {
            rolePermissions: {
              include: { permission: true },
            },
          },
        },
      },
    });

    const permissionSet = new Set<string>();
    for (const ur of userRoles) {
      for (const rp of ur.role.rolePermissions) {
        permissionSet.add(rp.permission.code);
      }
    }
    return Array.from(permissionSet);
  }

  private async auditLoginAttempt(
    email: string,
    success: boolean,
    ipAddress?: string,
    reason?: string,
    entityId?: string,
  ): Promise<void> {
    const afterState = success ? { email } : { email, reason: reason ?? 'UNKNOWN' };
    await this.prisma.auditLog.create({
      data: {
        actorType: 'USER',
        actorId: null,
        actorEmailSnapshot: email,
        action: success ? 'LOGIN_SUCCESS' : 'LOGIN_FAILED',
        entityType: 'user',
        entityId: entityId ?? '00000000-0000-0000-0000-000000000000',
        afterState: afterState as Prisma.JsonObject,
        ipAddress,
        requestId: null,
      },
    }).catch((err) => logger.error({ err }, 'Failed to write audit log'));
  }

  private async auditEvent(
    action: string,
    entityType: string,
    entityId: string,
    afterState: Record<string, unknown>,
    ipAddress?: string,
  ): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorType: 'USER',
        actorId: null,
        actorEmailSnapshot: null,
        action,
        entityType,
        entityId,
        afterState: afterState as Prisma.JsonObject,
        ipAddress,
        requestId: null,
      },
    }).catch((err) => logger.error({ err }, 'Failed to write audit log'));
  }
}
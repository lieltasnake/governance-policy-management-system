import { describe, expect, it, vi, beforeEach } from 'vitest';
import argon2 from 'argon2';
import { AuthService } from '../../src/modules/auth/auth.service';
import { AuthRepository } from '../../src/modules/auth/auth.repository';
import { PrismaClient } from '@prisma/client';
import { UnauthorizedError } from '../../src/common/errors/appError';

interface MockPrisma {
  user: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  userRole: {
    findMany: ReturnType<typeof vi.fn>;
  };
  refreshToken: {
    findUnique: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
  };
  auditLog: {
    create: ReturnType<typeof vi.fn>;
  };
}

function createMockPrisma(): MockPrisma {
  return {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    userRole: {
      findMany: vi.fn(),
    },
    refreshToken: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      findMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
  };
}

function createMockAuthRepository(_mockPrisma: MockPrisma) {
  return {
    findUserByEmail: vi.fn(),
    updateLastLogin: vi.fn(),
    updatePassword: vi.fn(),
    revokeAllRefreshTokens: vi.fn(),
  };
}

function activeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: 'user@gpms.local',
    passwordHash: 'hash',
    fullName: 'Test User',
    isActive: true,
    mustChangePassword: false,
    roles: [{ role: { id: 'role-1', name: 'EMPLOYEE', description: 'General staff' } }],
    employeeCode: 'TEST-001',
    departmentId: null,
    deactivatedAt: null,
    lastLoginAt: null,
    ...overrides,
  };
}

describe('AuthService', () => {
  let mockPrisma: MockPrisma;
  let mockAuthRepo: ReturnType<typeof createMockAuthRepository>;
  let authService: AuthService;

  beforeEach(() => {
    mockPrisma = createMockPrisma();
    mockAuthRepo = createMockAuthRepository(mockPrisma);
    authService = new AuthService(mockPrisma as unknown as PrismaClient, mockAuthRepo as unknown as AuthRepository);
  });

  describe('login', () => {
    it('throws INVALID_CREDENTIALS for non-existent user', async () => {
      mockAuthRepo.findUserByEmail.mockResolvedValue(null);

      await expect(authService.login('nonexistent@gpms.local', 'password')).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
    });

    it('audits failed login with nil UUID entityId (never placeholder string)', async () => {
      mockAuthRepo.findUserByEmail.mockResolvedValue(null);

      await expect(authService.login('nonexistent@gpms.local', 'password')).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });

      expect(mockPrisma.auditLog.create).toHaveBeenCalled();
      const data = mockPrisma.auditLog.create.mock.calls[0][0].data;
      expect(data.entityId).toBe('00000000-0000-0000-0000-000000000000');
      expect(data.entityId).not.toBe('unknown');
      expect(data.action).toBe('LOGIN_FAILED');
    });

    it('throws ACCOUNT_DEACTIVATED for inactive user', async () => {
      mockAuthRepo.findUserByEmail.mockResolvedValue(
        activeUser({ isActive: false, deactivatedAt: new Date() }),
      );

      await expect(authService.login('inactive@gpms.local', 'password')).rejects.toMatchObject({
        code: 'ACCOUNT_DEACTIVATED',
      });
    });

    it('throws INVALID_CREDENTIALS for wrong password', async () => {
      const passwordHash = await argon2.hash('correct-password');
      mockAuthRepo.findUserByEmail.mockResolvedValue(activeUser({ passwordHash }));
      mockPrisma.userRole.findMany.mockResolvedValue([]);
      mockPrisma.refreshToken.create.mockResolvedValue({});

      await expect(authService.login('user@gpms.local', 'wrong-password')).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
    }, 10000);

    it('returns accessToken, refreshToken and user data on successful login', async () => {
      const passwordHash = await argon2.hash('correct-password');
      mockAuthRepo.findUserByEmail.mockResolvedValue(activeUser({ passwordHash }));
      mockPrisma.userRole.findMany.mockResolvedValue([]);
      mockPrisma.refreshToken.create.mockResolvedValue({});
      mockPrisma.auditLog.create.mockResolvedValue({});

      const result = await authService.login('user@gpms.local', 'correct-password');

      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
      expect(typeof result.refreshToken).toBe('string');
      expect(result.user).toMatchObject({
        id: 'user-1',
        email: 'user@gpms.local',
        fullName: 'Test User',
        roles: ['EMPLOYEE'],
        mustChangePassword: false,
      });
      expect(mockAuthRepo.updateLastLogin).toHaveBeenCalledWith('user-1');
      expect(mockPrisma.refreshToken.create).toHaveBeenCalled();
      expect(mockPrisma.auditLog.create).toHaveBeenCalled();
    });

    it('creates the refresh token in a stable family id', async () => {
      const passwordHash = await argon2.hash('correct-password');
      mockAuthRepo.findUserByEmail.mockResolvedValue(activeUser({ passwordHash }));
      mockPrisma.userRole.findMany.mockResolvedValue([]);
      mockPrisma.refreshToken.create.mockResolvedValue({});
      mockPrisma.auditLog.create.mockResolvedValue({});

      await authService.login('user@gpms.local', 'correct-password');

      const createArgs = mockPrisma.refreshToken.create.mock.calls[0][0];
      expect(createArgs.data.tokenFamilyId).toEqual(expect.any(String));
    });

    it('includes mustChangePassword in response when true', async () => {
      const passwordHash = await argon2.hash('correct-password');
      mockAuthRepo.findUserByEmail.mockResolvedValue(
        activeUser({
          email: 'admin@gpms.local',
          passwordHash,
          fullName: 'Admin User',
          mustChangePassword: true,
          roles: [
            { role: { id: 'role-1', name: 'SUPER_ADMIN', description: 'System admin' } },
            { role: { id: 'role-2', name: 'EMPLOYEE', description: 'General staff' } },
          ],
        }),
      );
      mockPrisma.userRole.findMany.mockResolvedValue([
        {
          role: {
            id: 'role-1',
            name: 'SUPER_ADMIN',
            rolePermissions: [
              { permission: { code: 'user:read' } },
              { permission: { code: 'user:manage' } },
            ],
          },
        },
        {
          role: {
            id: 'role-2',
            name: 'EMPLOYEE',
            rolePermissions: [{ permission: { code: 'policy:read' } }],
          },
        },
      ]);
      mockPrisma.refreshToken.create.mockResolvedValue({});
      mockPrisma.auditLog.create.mockResolvedValue({});

      const result = await authService.login('admin@gpms.local', 'correct-password');

      expect(result.user.mustChangePassword).toBe(true);
      expect(result.user.permissions).toContain('user:read');
      expect(result.user.permissions).toContain('user:manage');
      expect(result.user.permissions).toContain('policy:read');
    });
  });

  describe('refresh', () => {
    it('throws REFRESH_TOKEN_MISSING when token not provided', async () => {
      await expect(authService.refresh(undefined, undefined)).rejects.toMatchObject({
        code: 'REFRESH_TOKEN_MISSING',
      });
    });

    it('throws INVALID_REFRESH_TOKEN for malformed token', async () => {
      await expect(authService.refresh(undefined, 'invalid-token')).rejects.toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
    });

    it('revokes the whole family when a revoked token is reused', async () => {
      // A valid (signed) but already-revoked token is looked up by hash.
      const { signRefreshToken } = await import('../../src/modules/auth/tokens/refresh');
      const token = await signRefreshToken({ sub: 'user-1', familyId: 'family-1', tokenId: 'token-1' });
      const { hashRefreshToken } = await import('../../src/modules/auth/tokens/refresh');
      const tokenHash = hashRefreshToken(token);

      const revokedToken = {
        id: 'token-1',
        userId: 'user-1',
        tokenFamilyId: 'family-1',
        tokenHash,
        revokedAt: new Date(),
      };

      // findValidRefreshToken() queries with { tokenHash, revokedAt: null } and
      // must miss; the reuse lookup queries with { tokenHash } and must hit.
      mockPrisma.refreshToken.findUnique.mockImplementation((args: { where: Record<string, unknown> }) =>
        Promise.resolve('revokedAt' in args.where ? null : revokedToken),
      );
      mockPrisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.auditLog.create.mockResolvedValue({});

      await expect(authService.refresh(undefined, token)).rejects.toMatchObject({
        code: 'REFRESH_TOKEN_REUSE_DETECTED',
      });

      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tokenFamilyId: 'family-1', revokedAt: null },
        }),
      );
    });
  });

  describe('changePassword', () => {
    it('throws INVALID_CURRENT_PASSWORD for wrong current password', async () => {
      const passwordHash = await argon2.hash('current-password');
      mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@gpms.local' });
      mockAuthRepo.findUserByEmail.mockResolvedValue(activeUser({ passwordHash, mustChangePassword: true }));
      mockPrisma.auditLog.create.mockResolvedValue({});

      await expect(
        authService.changePassword('user-1', 'wrong-password', 'new-password-123'),
      ).rejects.toMatchObject({
        code: 'INVALID_CURRENT_PASSWORD',
      });

      expect(mockPrisma.auditLog.create).toHaveBeenCalled();
    });

    it('throws USER_NOT_FOUND (not a TypeError) when the user record is missing', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(
        authService.changePassword('missing-user', 'current-password', 'new-password-123'),
      ).rejects.toMatchObject({
        code: 'USER_NOT_FOUND',
      });
    });

    it('updates password, clears mustChangePassword and revokes tokens on success', async () => {
      const passwordHash = await argon2.hash('current-password');
      mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@gpms.local' });
      mockAuthRepo.findUserByEmail.mockResolvedValue(activeUser({ passwordHash, mustChangePassword: true }));
      mockAuthRepo.updatePassword.mockResolvedValue(undefined);
      mockAuthRepo.revokeAllRefreshTokens.mockResolvedValue(undefined);
      mockPrisma.auditLog.create.mockResolvedValue({});

      await authService.changePassword('user-1', 'current-password', 'new-password-123');

      expect(mockAuthRepo.updatePassword).toHaveBeenCalledWith('user-1', expect.any(String));
      expect(mockAuthRepo.revokeAllRefreshTokens).toHaveBeenCalledWith('user-1', 'PASSWORD_CHANGED');
      expect(mockPrisma.auditLog.create).toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('revokes token family on logout', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-1',
        userId: 'user-1',
        tokenFamilyId: 'family-1',
        tokenHash: 'hash',
        revokedAt: null,
      });
      mockPrisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.auditLog.create.mockResolvedValue({});

      await authService.logout(undefined, 'some-token');

      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tokenFamilyId: 'family-1', revokedAt: null },
        }),
      );
      expect(mockPrisma.auditLog.create).toHaveBeenCalled();
    });

    it('does nothing if token not found or already revoked', async () => {
      mockPrisma.refreshToken.findUnique.mockResolvedValue(null);

      await authService.logout(undefined, 'some-token');

      expect(mockPrisma.refreshToken.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('getMe', () => {
    it('returns user with roles and permissions', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@gpms.local' });
      mockAuthRepo.findUserByEmail.mockResolvedValue(
        activeUser({
          roles: [
            { role: { id: 'role-1', name: 'POLICY_OWNER', description: 'Policy author' } },
            { role: { id: 'role-2', name: 'EMPLOYEE', description: 'General staff' } },
          ],
        }),
      );
      mockPrisma.userRole.findMany.mockResolvedValue([
        {
          role: {
            id: 'role-1',
            name: 'POLICY_OWNER',
            rolePermissions: [{ permission: { code: 'policy:create' } }],
          },
        },
        {
          role: {
            id: 'role-2',
            name: 'EMPLOYEE',
            rolePermissions: [{ permission: { code: 'policy:read' } }],
          },
        },
      ]);

      const result = await authService.getMe('user-1');

      expect(result).toMatchObject({
        id: 'user-1',
        email: 'user@gpms.local',
        roles: ['POLICY_OWNER', 'EMPLOYEE'],
        permissions: ['policy:create', 'policy:read'],
        mustChangePassword: false,
      });
    });

    it('throws USER_NOT_FOUND for non-existent user', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(authService.getMe('non-existent')).rejects.toThrow(UnauthorizedError);
    });

    it('throws ACCOUNT_DEACTIVATED for inactive user', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@gpms.local' });
      mockAuthRepo.findUserByEmail.mockResolvedValue(activeUser({ isActive: false, deactivatedAt: new Date() }));

      await expect(authService.getMe('user-1')).rejects.toMatchObject({
        code: 'ACCOUNT_DEACTIVATED',
      });
    });
  });
});

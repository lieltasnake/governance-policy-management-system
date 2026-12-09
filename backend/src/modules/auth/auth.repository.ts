import { PrismaClient } from '@prisma/client';

export interface UserWithRoles {
  id: string;
  employeeCode: string;
  email: string;
  passwordHash: string;
  fullName: string;
  departmentId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  deactivatedAt: Date | null;
  lastLoginAt: Date | null;
  roles: Array<{
    role: {
      id: string;
      name: string;
      description: string;
    };
  }>;
}

export class AuthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findUserByEmail(email: string): Promise<UserWithRoles | null> {
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: {
        userRoles: {
          include: { role: true },
        },
      },
    });

    if (!user) return null;

    return {
      id: user.id,
      employeeCode: user.employeeCode,
      email: user.email,
      passwordHash: user.passwordHash,
      fullName: user.fullName,
      departmentId: user.departmentId,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      deactivatedAt: user.deactivatedAt,
      lastLoginAt: user.lastLoginAt,
      roles: user.userRoles.map((ur) => ({
        role: {
          id: ur.role.id,
          name: ur.role.name,
          description: ur.role.description,
        },
      })),
    };
  }

  async updateLastLogin(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  }

  async updatePassword(userId: string, newPasswordHash: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: newPasswordHash,
        mustChangePassword: false,
      },
    });
  }

  async revokeAllRefreshTokens(userId: string, reason: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date(), revocationReason: reason },
    });
  }
}
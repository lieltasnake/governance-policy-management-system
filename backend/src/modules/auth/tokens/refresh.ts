import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../../../config/env';

const REFRESH_SECRET = new TextEncoder().encode(env.JWT_REFRESH_SECRET);

export interface RefreshTokenPayload {
  sub: string;
  familyId: string;
  tokenId: string;
}

export function generateTokenId(): string {
  return randomUUID();
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function signRefreshToken(payload: RefreshTokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${env.REFRESH_TOKEN_TTL_DAYS}d`)
    .setSubject(payload.sub)
    .sign(REFRESH_SECRET);
}

export async function verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
  const { payload } = await jwtVerify(token, REFRESH_SECRET, {
    algorithms: ['HS256'],
  });
  return payload as unknown as RefreshTokenPayload;
}

export interface CreatedRefreshToken {
  token: string;
  id: string;
}

export async function createRefreshToken(
  prisma: PrismaClient,
  userId: string,
  familyId: string,
  tokenId: string,
  expiresAt: Date,
): Promise<CreatedRefreshToken> {
  const payload: RefreshTokenPayload = { sub: userId, familyId, tokenId };
  const token = await signRefreshToken(payload);
  const tokenHash = hashRefreshToken(token);

  const created = await prisma.refreshToken.create({
    data: {
      userId,
      tokenFamilyId: familyId,
      tokenHash,
      expiresAt,
    },
  });

  return { token, id: created.id };
}

export async function revokeRefreshTokenFamily(
  prisma: PrismaClient,
  familyId: string,
  revokedByTokenId?: string,
  revocationReason?: string,
): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { tokenFamilyId: familyId, revokedAt: null },
    data: {
      revokedAt: new Date(),
      revocationReason: revocationReason ?? 'FAMILY_REVOKED',
      ...(revokedByTokenId ? { replacedByTokenId: revokedByTokenId } : {}),
    },
  });
}

export async function rotateRefreshToken(
  prisma: PrismaClient,
  oldTokenId: string,
  familyId: string,
  newExpiresAt: Date,
): Promise<string> {
  const oldToken = await prisma.refreshToken.findUnique({
    where: { id: oldTokenId },
    select: { userId: true },
  });

  if (!oldToken) {
    throw new Error('Old token not found');
  }

  const newTokenId = generateTokenId();
  const { token: newToken, id: newTokenDbId } = await createRefreshToken(prisma, oldToken.userId, familyId, newTokenId, newExpiresAt);

  await prisma.refreshToken.update({
    where: { id: oldTokenId },
    data: {
      revokedAt: new Date(),
      revocationReason: 'ROTATED',
      replacedByTokenId: newTokenDbId,
    },
  });

  return newToken;
}

export async function findValidRefreshToken(
  prisma: PrismaClient,
  tokenHash: string,
) {
  return prisma.refreshToken.findUnique({
    where: { tokenHash, revokedAt: null },
    include: { user: { include: { userRoles: { include: { role: true } } } } },
  });
}

export async function revokeAllUserRefreshTokens(
  prisma: PrismaClient,
  userId: string,
  reason: string,
): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date(), revocationReason: reason },
  });
}
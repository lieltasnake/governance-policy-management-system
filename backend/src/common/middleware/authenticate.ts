import type { Request, Response, NextFunction } from 'express';
import { UnauthorizedError, ForbiddenError } from '../errors/appError';
import { verifyAccessToken, AccessTokenPayload } from '../../modules/auth/tokens/jwt';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

export interface AuthUser {
  id: string;
  email: string;
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new UnauthorizedError('Authorization header missing or invalid', 'MISSING_AUTHORIZATION'));
    return;
  }

  const token = authHeader.slice(7);

  verifyAccessToken(token)
    .then(async (payload) => {
      // Verify user still exists and is active
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, isActive: true },
      });

      if (!user) {
        next(new UnauthorizedError('User no longer exists', 'USER_NOT_FOUND'));
        return;
      }

      if (!user.isActive) {
        next(new UnauthorizedError('Account is deactivated', 'ACCOUNT_DEACTIVATED'));
        return;
      }

      req.user = {
        id: payload.sub,
        email: payload.email,
        roles: payload.roles,
        permissions: payload.permissions,
        mustChangePassword: payload.mustChangePassword,
      };
      next();
    })
    .catch((err) => {
      if (err.name === 'JWTExpired') {
        next(new UnauthorizedError('Access token expired', 'TOKEN_EXPIRED'));
      } else {
        next(new UnauthorizedError('Invalid access token', 'INVALID_TOKEN'));
      }
    });
}

export function requirePermission(permissionCode: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    if (!req.user.permissions.includes(permissionCode)) {
      next(new ForbiddenError(`Permission '${permissionCode}' required`, 'INSUFFICIENT_PERMISSIONS'));
      return;
    }

    next();
  };
}

export function requireAnyPermission(permissionCodes: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    const hasAny = permissionCodes.some((code) => req.user!.permissions.includes(code));
    if (!hasAny) {
      next(
        new ForbiddenError(
          `One of permissions [${permissionCodes.join(', ')}] required`,
          'INSUFFICIENT_PERMISSIONS',
        ),
      );
      return;
    }

    next();
  };
}

export function requireNoMustChangePassword(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    return;
  }

  if (req.user.mustChangePassword) {
    next(new ForbiddenError('Password change required before accessing this resource', 'PASSWORD_CHANGE_REQUIRED'));
    return;
  }

  next();
}
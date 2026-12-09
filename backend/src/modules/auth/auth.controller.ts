import type { Request, Response, NextFunction } from 'express';
import { AuthService, LoginResult, RefreshResult } from './auth.service';
import { LoginInput, ChangePasswordInput } from './dtos';
import { env } from '../../config/env';

const REFRESH_TOKEN_COOKIE_NAME = 'gpms_rt';
const REFRESH_TOKEN_MAX_AGE_MS = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

function getRefreshTokenCookieOptions() {
  const isProduction = env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict' as const,
    maxAge: REFRESH_TOKEN_MAX_AGE_MS,
    domain: env.COOKIE_DOMAIN,
    path: '/api/v1/auth',
  };
}

function getClearRefreshTokenCookieOptions() {
  const isProduction = env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict' as const,
    maxAge: 0,
    domain: env.COOKIE_DOMAIN,
    path: '/api/v1/auth',
  };
}

function readRefreshTokenCookie(req: Request): string | undefined {
  return req.cookies?.[REFRESH_TOKEN_COOKIE_NAME];
}

function setRefreshTokenCookie(res: Response, token: string): void {
  res.cookie(REFRESH_TOKEN_COOKIE_NAME, token, getRefreshTokenCookieOptions());
}

function clearRefreshTokenCookie(res: Response): void {
  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, getClearRefreshTokenCookieOptions());
}

function toAuthPayload(result: LoginResult | RefreshResult) {
  return { accessToken: result.accessToken, user: result.user };
}

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password } = req.body as LoginInput;
      const ipAddress = req.ip;
      const result = await this.authService.login(email, password, ipAddress);
      setRefreshTokenCookie(res, result.refreshToken);
      res.status(200).json({ success: true, data: toAuthPayload(result) });
    } catch (err) {
      next(err);
    }
  };

  refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ipAddress = req.ip;
      const refreshToken = readRefreshTokenCookie(req);
      const result = await this.authService.refresh(ipAddress, refreshToken);
      setRefreshTokenCookie(res, result.refreshToken);
      res.status(200).json({ success: true, data: toAuthPayload(result) });
    } catch (err) {
      next(err);
    }
  };

  logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ipAddress = req.ip;
      const refreshToken = readRefreshTokenCookie(req);
      await this.authService.logout(ipAddress, refreshToken);
      clearRefreshTokenCookie(res);
      res.status(200).json({ success: true, data: { message: 'Logged out successfully' } });
    } catch (err) {
      next(err);
    }
  };

  me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user!.id;
      const user = await this.authService.getMe(userId);
      res.status(200).json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  };

  changePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user!.id;
      const { currentPassword, newPassword } = req.body as ChangePasswordInput;
      const ipAddress = req.ip;
      await this.authService.changePassword(userId, currentPassword, newPassword, ipAddress);
      clearRefreshTokenCookie(res);
      res.status(200).json({ success: true, data: { message: 'Password changed successfully' } });
    } catch (err) {
      next(err);
    }
  };
}
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import { env } from '../../../config/env';

const ACCESS_SECRET = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const ACCESS_TOKEN_TTL = `${env.ACCESS_TOKEN_TTL_SECONDS}s`;

export interface AccessTokenPayload extends JWTPayload {
  sub: string;
  email: string;
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
}

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_TTL)
    .setSubject(payload.sub)
    .sign(ACCESS_SECRET);
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, ACCESS_SECRET, {
    algorithms: ['HS256'],
  });
  return payload as unknown as AccessTokenPayload;
}
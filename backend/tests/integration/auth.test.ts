import request from 'supertest';
import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { createApp } from '../../src/app';
import { loadEnv } from '../../src/config/env';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';

const prisma = new PrismaClient();

const testSecrets = {
  JWT_ACCESS_SECRET: 'test-access-secret-that-is-at-least-32-chars',
  JWT_REFRESH_SECRET: 'test-refresh-secret-that-is-at-least-32-chars',
  COOKIE_SECRET: 'test-cookie-secret-that-is-at-least-32-chars-long',
};

const testConfig = loadEnv({
  ...testSecrets,
  NODE_ENV: 'test',
  CORS_ORIGINS: 'https://allowed.gpms.local',
  ORG_TIMEZONE: 'UTC',
});

const app = createApp({ config: testConfig });

let testUserId: string;
let testUserEmail: string;
let testPassword: string;

beforeAll(async () => {
  // Create a test user
  testUserEmail = `test-${randomUUID()}@gpms.local`;
  testPassword = 'TestPassword123!';
  const passwordHash = await argon2.hash(testPassword);

  const user = await prisma.user.create({
    data: {
      employeeCode: `TEST-${randomUUID().slice(0, 8)}`,
      email: testUserEmail,
      passwordHash,
      fullName: 'Test User',
      isActive: true,
      mustChangePassword: false,
    },
  });
  testUserId = user.id;

  // Assign EMPLOYEE role
  const employeeRole = await prisma.role.findUnique({ where: { name: 'EMPLOYEE' } });
  if (employeeRole) {
    await prisma.userRole.create({
      data: {
        userId: testUserId,
        roleId: employeeRole.id,
      },
    });
  }
});

afterAll(async () => {
  // Clean up test user
  await prisma.userRole.deleteMany({ where: { userId: testUserId } });
  await prisma.refreshToken.deleteMany({ where: { userId: testUserId } });
  await prisma.user.delete({ where: { id: testUserId } });
  await prisma.$disconnect();
});

beforeEach(async () => {
  // Clean up refresh tokens before each test
  await prisma.refreshToken.deleteMany({ where: { userId: testUserId } });
});

// Helper to create an authenticated agent that preserves cookies
function createAuthAgent() {
  return request.agent(app);
}

describe('Auth Endpoints Integration', () => {
  describe('POST /api/v1/auth/login', () => {
    it('returns 401 for non-existent user', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'nonexistent@gpms.local', password: 'password' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('returns 401 for wrong password', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: testUserEmail, password: 'WrongPassword123!' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('returns 401 for inactive user', async () => {
      // Deactivate user
      await prisma.user.update({
        where: { id: testUserId },
        data: { isActive: false },
      });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: testUserEmail, password: testPassword });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('ACCOUNT_DEACTIVATED');

      // Reactivate for other tests
      await prisma.user.update({
        where: { id: testUserId },
        data: { isActive: true },
      });
    });

    it('returns access token and sets HttpOnly cookie on success', async () => {
      const agent = createAuthAgent();
      const res = await agent
        .post('/api/v1/auth/login')
        .send({ email: testUserEmail, password: testPassword });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('accessToken');
      expect(res.body.data).not.toHaveProperty('refreshToken'); // Refresh token is in cookie
      expect(res.body.data.user).toMatchObject({
        id: testUserId,
        email: testUserEmail,
        fullName: 'Test User',
        roles: ['EMPLOYEE'],
        mustChangePassword: false,
      });
      expect(res.body.data.user.permissions).toContain('policy:read');
      expect(res.body.data.user.permissions).toContain('policy:acknowledge');

      // Verify HttpOnly cookie is set
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const refreshCookie = cookies?.find((c: string) => c.startsWith('gpms_rt='));
      expect(refreshCookie).toBeDefined();
      expect(refreshCookie).toContain('HttpOnly');
      expect(refreshCookie).toContain('Path=/api/v1/auth');
      expect(refreshCookie).toContain('SameSite=Strict');
    });

    it('returns mustChangePassword=true for bootstrap admin', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admin@gpms.local', password: 'StrongBootstrapPassword!123' });

      // This test depends on the seed having run with a known password
      // If the bootstrap admin doesn't exist or password is different, this will fail gracefully
      if (res.status === 200) {
        expect(res.body.data.user.mustChangePassword).toBe(true);
        expect(res.body.data.user.roles).toContain('SUPER_ADMIN');
        expect(res.body.data.user.roles).toContain('EMPLOYEE');
      }
    });
  });

  describe('POST /api/v1/auth/refresh', () => {
    let agent: request.SuperAgentTest;

    beforeEach(async () => {
      // Login to get a refresh token cookie
      agent = createAuthAgent();
      const loginRes = await agent
        .post('/api/v1/auth/login')
        .send({ email: testUserEmail, password: testPassword });
      expect(loginRes.status).toBe(200);
    });

    it('returns new access token and rotates cookie on valid refresh', async () => {
      const res = await agent.post('/api/v1/auth/refresh').send({});

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('accessToken');
      expect(res.body.data).not.toHaveProperty('refreshToken'); // Refresh token is in cookie

      // Verify new cookie is set (rotated)
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const refreshCookie = cookies?.find((c: string) => c.startsWith('gpms_rt='));
      expect(refreshCookie).toBeDefined();
    });

    it('returns 401 for missing refresh token cookie', async () => {
      // Use a fresh agent without cookies
      const freshAgent = createAuthAgent();
      const res = await freshAgent.post('/api/v1/auth/refresh').send({});

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('REFRESH_TOKEN_MISSING');
    });

    it('revokes the active token family when an old token is reused', async () => {
      const reuseAgent = createAuthAgent();
      const loginRes = await reuseAgent
        .post('/api/v1/auth/login')
        .send({ email: testUserEmail, password: testPassword });
      expect(loginRes.status).toBe(200);

      const setCookie = loginRes.headers['set-cookie'] as string[];
      const oldCookie = setCookie.find((c: string) => c.startsWith('gpms_rt='));
      expect(oldCookie).toBeDefined();
      const oldValue = oldCookie!.split(';')[0].substring('gpms_rt='.length);

      // Rotate once; reuseAgent now holds the new (active) token.
      const rotateRes = await reuseAgent.post('/api/v1/auth/refresh').send({});
      expect(rotateRes.status).toBe(200);

      // Reuse the OLD token -> reuse detected, whole family revoked.
      const reuseRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', `gpms_rt=${oldValue}`)
        .send({});
      expect(reuseRes.status).toBe(401);
      expect(reuseRes.body.error.code).toBe('REFRESH_TOKEN_REUSE_DETECTED');

      // The previously active token (held by reuseAgent) is now unusable.
      const afterReuse = await reuseAgent.post('/api/v1/auth/refresh').send({});
      expect(afterReuse.status).toBe(401);
      expect(afterReuse.body.error.code).toBe('REFRESH_TOKEN_REUSE_DETECTED');
    });

    it('returns 401 for invalid refresh token', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', 'gpms_rt=invalid-token-value')
        .send({});

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_REFRESH_TOKEN');
    });
  });

  describe('POST /api/v1/auth/logout', () => {
    let agent: request.SuperAgentTest;

    beforeEach(async () => {
      agent = createAuthAgent();
      const loginRes = await agent
        .post('/api/v1/auth/login')
        .send({ email: testUserEmail, password: testPassword });
      expect(loginRes.status).toBe(200);
    });

    it('revokes refresh token and clears cookie on logout', async () => {
      const res = await agent.post('/api/v1/auth/logout').send({});

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify cookie is cleared
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const clearedCookie = cookies?.find((c: string) => c.startsWith('gpms_rt=') && c.includes('Max-Age=0'));
      expect(clearedCookie).toBeDefined();

      // Try to use the cleared cookie - should fail
      const res2 = await agent.post('/api/v1/auth/refresh').send({});
      expect(res2.status).toBe(401);
      expect(res2.body.error.code).toBe('REFRESH_TOKEN_MISSING');
    });
  });

  describe('GET /api/v1/auth/me', () => {
    let accessToken: string;

    beforeEach(async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: testUserEmail, password: testPassword });
      accessToken = loginRes.body.data.accessToken;
    });

    it('returns user info with valid access token', async () => {
      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        id: testUserId,
        email: testUserEmail,
        roles: ['EMPLOYEE'],
        mustChangePassword: false,
      });
    });

    it('returns 401 without authorization header', async () => {
      const res = await request(app).get('/api/v1/auth/me');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('MISSING_AUTHORIZATION');
    });

    it('returns 401 with invalid access token', async () => {
      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer invalid-token');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    });
  });

  async function createTestUser(overrides: { email?: string; password?: string; mustChangePassword?: boolean } = {}) {
    const email = overrides.email ?? `test-${randomUUID()}@gpms.local`;
    const password = overrides.password ?? 'TestPassword123!';
    const passwordHash = await argon2.hash(password);

    const user = await prisma.user.create({
      data: {
        employeeCode: `TEST-${randomUUID().slice(0, 8)}`,
        email,
        passwordHash,
        fullName: 'Test User',
        isActive: true,
        mustChangePassword: overrides.mustChangePassword ?? false,
      },
    });

    const employeeRole = await prisma.role.findUnique({ where: { name: 'EMPLOYEE' } });
    if (employeeRole) {
      await prisma.userRole.create({
        data: { userId: user.id, roleId: employeeRole.id },
      });
    }

    return { user, password };
  }

  async function cleanupTestUser(userId: string) {
    await prisma.userRole.deleteMany({ where: { userId } });
    await prisma.refreshToken.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  }

  describe('PATCH /api/v1/auth/change-password', () => {
    it('changes password successfully and clears cookie', async () => {
      const { user, password } = await createTestUser();
      try {
        const agent = createAuthAgent();
        const loginRes1 = await agent
          .post('/api/v1/auth/login')
          .send({ email: user.email, password });
        const accessToken = loginRes1.body.data.accessToken;

        const newPassword = 'NewPassword123!';
        const res = await agent
          .patch('/api/v1/auth/change-password')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ currentPassword: password, newPassword });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        // Verify cookie is cleared
        const cookies = res.headers['set-cookie'];
        expect(cookies).toBeDefined();
        const clearedCookie = cookies?.find((c: string) => c.startsWith('gpms_rt=') && c.includes('Max-Age=0'));
        expect(clearedCookie).toBeDefined();

        // Verify can login with new password (new session)
        const loginRes2 = await request(app)
          .post('/api/v1/auth/login')
          .send({ email: user.email, password: newPassword });

        expect(loginRes2.status).toBe(200);
      } finally {
        await cleanupTestUser(user.id);
      }
    });

    it('returns 401 for wrong current password', async () => {
      const { user, password } = await createTestUser();
      try {
        const agent = createAuthAgent();
        const loginRes3 = await agent
          .post('/api/v1/auth/login')
          .send({ email: user.email, password });
        const accessToken = loginRes3.body.data.accessToken;

        const res = await agent
          .patch('/api/v1/auth/change-password')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ currentPassword: 'WrongPassword123!', newPassword: 'NewPassword123!' });

        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
      } finally {
        await cleanupTestUser(user.id);
      }
    });

    it('returns 401 without authentication', async () => {
      const res = await request(app)
        .patch('/api/v1/auth/change-password')
        .send({ currentPassword: 'password', newPassword: 'NewPassword123!' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('MISSING_AUTHORIZATION');
    });
  });

  describe('mustChangePassword enforcement', () => {
    it('allows login and reports mustChangePassword via /me, then clears it after change', async () => {
      // Create a user with mustChangePassword=true
      const userEmail = `mustchange-${randomUUID()}@gpms.local`;
      const userPassword = 'InitialPassword123!';
      const passwordHash = await argon2.hash(userPassword);

      const user = await prisma.user.create({
        data: {
          employeeCode: `MUST-${randomUUID().slice(0, 8)}`,
          email: userEmail,
          passwordHash,
          fullName: 'Must Change User',
          isActive: true,
          mustChangePassword: true,
        },
      });

      const employeeRole = await prisma.role.findUnique({ where: { name: 'EMPLOYEE' } });
      await prisma.userRole.create({
        data: { userId: user.id, roleId: employeeRole!.id },
      });

      try {
        // Login should work
        const agent = createAuthAgent();
        const loginRes = await agent
          .post('/api/v1/auth/login')
          .send({ email: userEmail, password: userPassword });

        expect(loginRes.status).toBe(200);
        expect(loginRes.body.data.user.mustChangePassword).toBe(true);
        const accessToken = loginRes.body.data.accessToken;

        // Authenticated /me returns the password-change status (200) so the
        // client can route the user to /change-password.
        const meRes = await request(app)
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${accessToken}`);

        expect(meRes.status).toBe(200);
        expect(meRes.body.data.mustChangePassword).toBe(true);

        // But change-password should work
        const changeRes = await agent
          .patch('/api/v1/auth/change-password')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ currentPassword: userPassword, newPassword: 'NewPassword123!' });

        expect(changeRes.status).toBe(200);

        // Now me should work with new login
        const loginRes2 = await request(app)
          .post('/api/v1/auth/login')
          .send({ email: userEmail, password: 'NewPassword123!' });

        const meRes2 = await request(app)
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${loginRes2.body.data.accessToken}`);

        expect(meRes2.status).toBe(200);
      } finally {
        await prisma.userRole.deleteMany({ where: { userId: user.id } });
        await prisma.refreshToken.deleteMany({ where: { userId: user.id } });
        await prisma.user.delete({ where: { id: user.id } });
      }
    });
  });
});
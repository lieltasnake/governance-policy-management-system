import request from 'supertest';
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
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
const app = createApp({ config: loadEnv({ ...testSecrets, NODE_ENV: 'test', CORS_ORIGINS: 'https://allowed.gpms.local', ORG_TIMEZONE: 'UTC' }) });

let superAdminId = '';
let superAdminToken = '';
let employeeId = '';
let employeeToken = '';
let deptId = '';

async function login(email: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  return res;
}

beforeAll(async () => {
  const dept = await prisma.department.create({ data: { name: `IT-${randomUUID().slice(0,8)}`, code: `IT${randomUUID().slice(0,6)}`.toUpperCase(), isActive: true } });
  deptId = dept.id;

  const saEmail = `sa-${randomUUID()}@gpms.local`;
  const saPass = 'StrongPassword!123';
  const sa = await prisma.user.create({ data: { employeeCode: `SA-${randomUUID().slice(0,8)}`, email: saEmail, passwordHash: await argon2.hash(saPass), fullName: 'SA User', isActive: true, mustChangePassword: false } });
  superAdminId = sa.id;
  const saRole = await prisma.role.findUnique({ where: { name: 'SUPER_ADMIN' } });
  const empRole = await prisma.role.findUnique({ where: { name: 'EMPLOYEE' } });
  await prisma.userRole.createMany({ data: [{ userId: sa.id, roleId: saRole!.id }, { userId: sa.id, roleId: empRole!.id }] });
  const saLogin = await login(saEmail, saPass);
  superAdminToken = saLogin.body.data.accessToken;

  const emEmail = `em-${randomUUID()}@gpms.local`;
  const emPass = 'StrongPassword!123';
  const em = await prisma.user.create({ data: { employeeCode: `EM-${randomUUID().slice(0,8)}`, email: emEmail, passwordHash: await argon2.hash(emPass), fullName: 'Emp User', isActive: true, mustChangePassword: false } });
  employeeId = em.id;
  await prisma.userRole.create({ data: { userId: em.id, roleId: empRole!.id } });
  const emLogin = await login(emEmail, emPass);
  employeeToken = emLogin.body.data.accessToken;
});

afterAll(async () => {
  for (const id of [superAdminId, employeeId]) {
    await prisma.userRole.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.refreshToken.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: id, entityType: 'user' } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id } }).catch(() => {});
  }
  await prisma.department.deleteMany({ where: { id: deptId } }).catch(() => {});
  await prisma.$disconnect();
});

describe('Users API', () => {
  it('GET /users requires auth', async () => {
    const res = await request(app).get('/api/v1/users');
    expect(res.status).toBe(401);
  });

  it('GET /users denies EMPLOYEE without user:read', async () => {
    const res = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${employeeToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
  });

  it('GET /users returns paginated list for SUPER_ADMIN', async () => {
    const res = await request(app).get('/api/v1/users?page=1&pageSize=10').set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data.items)).toBe(true);
    expect(res.body.data.page).toBe(1);
  });

  it('POST /users creates user and auto-assigns EMPLOYEE', async () => {
    const email = `new-${randomUUID()}@gpms.local`;
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ employeeCode: `NEW-${randomUUID().slice(0,8)}`, email, fullName: 'New User', password: 'StrongPassword!123', departmentId: deptId });
    expect(res.status).toBe(201);
    expect(res.body.data.email).toBe(email);
    expect(res.body.data.roles).toContain('EMPLOYEE');
    expect(res.body.data.mustChangePassword).toBe(true);
    // cleanup
    await prisma.userRole.deleteMany({ where: { userId: res.body.data.id } });
    await prisma.auditLog.deleteMany({ where: { entityId: res.body.data.id, entityType: 'user' } }).catch(() => {});
    await prisma.user.delete({ where: { id: res.body.data.id } });
  });

  it('POST /users rejects invalid body', async () => {
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: 'bad' });
    expect(res.status).toBe(400);
  });

  it('GET /users/:id returns detail', async () => {
    const res = await request(app).get(`/api/v1/users/${employeeId}`).set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(employeeId);
    expect(res.body.data).not.toHaveProperty('passwordHash');
  });

  it('PATCH /users/:id updates fields', async () => {
    const res = await request(app)
      .patch(`/api/v1/users/${employeeId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ fullName: 'Emp User Updated' });
    expect(res.status).toBe(200);
    expect(res.body.data.fullName).toBe('Emp User Updated');
  });

  it('PATCH /users/:id blocks self-deactivation', async () => {
    const res = await request(app)
      .patch(`/api/v1/users/${superAdminId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SELF_DEACTIVATION_FORBIDDEN');
  });

  it('PUT /users/:id/roles rejects removing EMPLOYEE', async () => {
    const res = await request(app)
      .put(`/api/v1/users/${employeeId}/roles`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ roleIds: [] });
    expect(res.status).toBe(400);
  });

  it('PUT /users/:id/roles denies non SUPER_ADMIN', async () => {
    const res = await request(app)
      .put(`/api/v1/users/${employeeId}/roles`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ roleIds: ['00000000-0000-0000-0000-000000000000'] });
    expect(res.status).toBe(403);
  });

  it('GET /roles returns roles list', async () => {
    const res = await request(app).get('/api/v1/roles').set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.some((r: any) => r.name === 'EMPLOYEE')).toBe(true);
  });
});


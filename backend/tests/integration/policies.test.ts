import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { loadEnv } from '../../src/config/env';

const prisma = new PrismaClient();
const testSecrets = {
  JWT_ACCESS_SECRET: 'test-access-secret-that-is-at-least-32-chars',
  JWT_REFRESH_SECRET: 'test-refresh-secret-that-is-at-least-32-chars',
  COOKIE_SECRET: 'test-cookie-secret-that-is-at-least-32-chars-long',
};
const app = createApp({
  config: loadEnv({
    ...testSecrets,
    NODE_ENV: 'test',
    CORS_ORIGINS: 'https://allowed.gpms.local',
    ORG_TIMEZONE: 'UTC',
  }),
});

let deptId = '';
let otherDeptId = '';
let categoryId = '';

let ownerId = '';
let ownerToken = '';
let otherOwnerId = '';
let otherOwnerToken = '';
let reviewerId = '';
let approverId = '';
let employeeId = '';
let employeeToken = '';

const createdPolicyIds: string[] = [];

async function createUserWithRoles(
  emailPrefix: string,
  roleNames: string[],
  departmentId: string | null,
) {
  const email = `${emailPrefix}-${randomUUID()}@gpms.local`;
  const password = 'StrongPassword!123';
  const user = await prisma.user.create({
    data: {
      employeeCode: `${emailPrefix.toUpperCase()}-${randomUUID().slice(0, 8)}`,
      email,
      passwordHash: await argon2.hash(password),
      fullName: `${emailPrefix} User`,
      departmentId,
      isActive: true,
      mustChangePassword: false,
    },
  });
  const roles = await prisma.role.findMany({ where: { name: { in: roleNames } } });
  await prisma.userRole.createMany({
    data: roles.map((r) => ({ userId: user.id, roleId: r.id })),
  });
  const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
  return { id: user.id, token: loginRes.body.data.accessToken as string };
}

beforeAll(async () => {
  const dept = await prisma.department.create({
    data: {
      name: `Sec-${randomUUID().slice(0, 8)}`,
      code: `SEC${randomUUID().slice(0, 6)}`.toUpperCase(),
      isActive: true,
    },
  });
  deptId = dept.id;

  const otherDept = await prisma.department.create({
    data: {
      name: `Fin-${randomUUID().slice(0, 8)}`,
      code: `FIN${randomUUID().slice(0, 6)}`.toUpperCase(),
      isActive: true,
    },
  });
  otherDeptId = otherDept.id;

  const cat = await prisma.policyCategory.create({
    data: {
      name: `InfoSec-${randomUUID().slice(0, 8)}`,
      code: `IS${randomUUID().slice(0, 6)}`.toUpperCase(),
      isActive: true,
    },
  });
  categoryId = cat.id;

  const owner = await createUserWithRoles('owner', ['POLICY_OWNER', 'EMPLOYEE'], deptId);
  ownerId = owner.id;
  ownerToken = owner.token;

  const otherOwner = await createUserWithRoles('otherowner', ['POLICY_OWNER', 'EMPLOYEE'], otherDeptId);
  otherOwnerId = otherOwner.id;
  otherOwnerToken = otherOwner.token;

  const rev = await createUserWithRoles('rev', ['REVIEWER', 'EMPLOYEE'], deptId);
  reviewerId = rev.id;

  const appUser = await createUserWithRoles('app', ['APPROVER', 'EMPLOYEE'], deptId);
  approverId = appUser.id;

  const emp = await createUserWithRoles('emp', ['EMPLOYEE'], otherDeptId);
  employeeId = emp.id;
  employeeToken = emp.token;
});

afterAll(async () => {
  for (const pid of createdPolicyIds) {
    const versions = await prisma.policyVersion.findMany({ where: { policyId: pid }, select: { id: true } });
    const vIds = versions.map((v) => v.id);
    if (vIds.length > 0) {
      await prisma.policyReview.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyApproval.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyVersion.deleteMany({ where: { id: { in: vIds } } }).catch(() => {});
    }
    await prisma.policy.deleteMany({ where: { id: pid } }).catch(() => {});
  }

  for (const uid of [ownerId, otherOwnerId, reviewerId, approverId, employeeId]) {
    if (!uid) continue;
    await prisma.notification.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.userRole.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.refreshToken.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: uid } }).catch(() => {});
  }

  if (categoryId) await prisma.policyCategory.deleteMany({ where: { id: categoryId } }).catch(() => {});
  if (deptId) await prisma.department.deleteMany({ where: { id: deptId } }).catch(() => {});
  if (otherDeptId) await prisma.department.deleteMany({ where: { id: otherDeptId } }).catch(() => {});
  await prisma.$disconnect();
});

describe('Policies API', () => {
  let policyId = '';
  let versionId = '';

  it('requires authentication on GET /policies', async () => {
    const res = await request(app).get('/api/v1/policies');
    expect(res.status).toBe(401);
  });

  it('denies EMPLOYEE from creating a policy', async () => {
    const res = await request(app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        policyCode: `POL-${randomUUID().slice(0, 6)}`,
        title: 'Unauthorized Policy',
        categoryId,
        owningDepartmentId: deptId,
        summary: 'Summary',
        content: 'Content',
      });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
  });

  it('creates a policy with v1 DRAFT and logs POLICY_CREATED', async () => {
    const code = `POL-SEC-${randomUUID().slice(0, 6).toUpperCase()}`;
    const res = await request(app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        policyCode: code,
        title: 'Information Security Policy',
        categoryId,
        owningDepartmentId: deptId,
        visibility: 'RESTRICTED_DEPARTMENT',
        reviewFrequencyMonths: 12,
        summary: 'Baseline security controls',
        content: 'All employees must follow MFA and least privilege.',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.policyCode).toBe(code);
    expect(res.body.data.versions).toHaveLength(1);
    expect(res.body.data.versions[0].versionNumber).toBe(1);
    expect(res.body.data.versions[0].versionLabel).toBe('1.0');
    expect(res.body.data.versions[0].status).toBe('DRAFT');

    policyId = res.body.data.id;
    versionId = res.body.data.versions[0].id;
    createdPolicyIds.push(policyId);

    const audit = await prisma.auditLog.findFirst({
      where: { entityType: 'policy', entityId: policyId, action: 'POLICY_CREATED' },
    });
    expect(audit).not.toBeNull();
  });

  it('lists policies with pagination and search filters, scoping out non-owners on DRAFT', async () => {
    const ownerList = await request(app)
      .get('/api/v1/policies?page=1&pageSize=10&q=Information')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.data.items.some((p: { id: string }) => p.id === policyId)).toBe(true);

    const empList = await request(app)
      .get('/api/v1/policies?page=1&pageSize=10')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(empList.status).toBe(200);
    expect(empList.body.data.items.some((p: { id: string }) => p.id === policyId)).toBe(false);
  });

  it('blocks non-owner POLICY_OWNER from viewing or updating another owner policy', async () => {
    const detail = await request(app)
      .get(`/api/v1/policies/${policyId}`)
      .set('Authorization', `Bearer ${otherOwnerToken}`);
    expect(detail.status).toBe(403);

    const patch = await request(app)
      .patch(`/api/v1/policies/${policyId}`)
      .set('Authorization', `Bearer ${otherOwnerToken}`)
      .send({ title: 'Hijacked Title' });
    expect(patch.status).toBe(403);
  });

  it('updates policy metadata and rejects status tampering on version PATCH', async () => {
    const patchPolicy = await request(app)
      .patch(`/api/v1/policies/${policyId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Information Security Policy v1' });
    expect(patchPolicy.status).toBe(200);
    expect(patchPolicy.body.data.title).toBe('Information Security Policy v1');

    const badVersionPatch = await request(app)
      .patch(`/api/v1/policy-versions/${versionId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'PUBLISHED' });
    expect(badVersionPatch.status).toBe(400);
    expect(badVersionPatch.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('blocks creating a second DRAFT while v1 is in flight', async () => {
    const res = await request(app)
      .post(`/api/v1/policies/${policyId}/versions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IN_FLIGHT_VERSION_EXISTS');
  });

  it('submits v1 for review, locks edits (immutability), and records audit log', async () => {
    const submitRes = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/submit-review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        reviewerIds: [reviewerId],
        approverIds: [approverId],
      });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.status).toBe('IN_REVIEW');
    expect(submitRes.body.data.reviewRound).toBe(1);
    expect(submitRes.body.data.reviews).toHaveLength(1);
    expect(submitRes.body.data.reviews[0].assignmentStatus).toBe('ACTIVE');
    expect(submitRes.body.data.approvals).toHaveLength(1);
    expect(submitRes.body.data.approvals[0].assignmentStatus).toBe('QUEUED');

    // Now editing v1 must fail with 409 VERSION_IMMUTABLE
    const editLocked = await request(app)
      .patch(`/api/v1/policy-versions/${versionId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Should Fail' });
    expect(editLocked.status).toBe(409);
    expect(editLocked.body.error.code).toBe('VERSION_IMMUTABLE');

    const versionsRes = await request(app)
      .get(`/api/v1/policies/${policyId}/versions`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(versionsRes.status).toBe(200);
    expect(versionsRes.body.data).toHaveLength(1);

    const audit = await prisma.auditLog.findFirst({
      where: {
        entityType: 'policy_version',
        entityId: versionId,
        action: 'POLICY_VERSION_SUBMITTED_FOR_REVIEW',
      },
    });
    expect(audit).not.toBeNull();
  });
});

import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { loadEnv } from '../../src/config/env';
import { runScheduledPublicationJob } from '../../src/jobs/scheduledPublication.job';
import { getOrgTodayDate } from '../../src/modules/policies/publication.service';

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

let dept1Id = '';
let dept2Id = '';
let categoryId = '';

let govAdminId = '';
let govAdminToken = '';
let ownerId = '';
let ownerToken = '';
let reviewerId = '';
let reviewerToken = '';
let approverId = '';
let approverToken = '';
let empDept1Id = '';
let empDept1Token = '';
let empDept2Id = '';
let empDept2Token = '';

const createdPolicyIds: string[] = [];

async function createUser(prefix: string, roleNames: string[], departmentId: string, passwordHash: string, password: string) {
  const email = `${prefix}-${randomUUID()}@gpms.local`;
  const user = await prisma.user.create({
    data: {
      employeeCode: `${prefix.toUpperCase()}-${randomUUID().slice(0, 8)}`,
      email,
      passwordHash,
      fullName: `${prefix} User`,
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

async function createApprovedPolicy(codePrefix: string) {
  const createRes = await request(app)
    .post('/api/v1/policies')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      policyCode: `${codePrefix}-${randomUUID().slice(0, 6).toUpperCase()}`,
      title: 'Lifecycle Policy',
      categoryId,
      owningDepartmentId: dept1Id,
      summary: 'Lifecycle summary',
      content: 'Lifecycle content',
    });
  expect(createRes.status).toBe(201);
  const policyId = createRes.body.data.id as string;
  const versionId = createRes.body.data.versions[0].id as string;
  createdPolicyIds.push(policyId);

  await request(app)
    .post(`/api/v1/policy-versions/${versionId}/submit-review`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ reviewerIds: [reviewerId], approverIds: [approverId] });

  await request(app)
    .post(`/api/v1/policy-versions/${versionId}/reviews`)
    .set('Authorization', `Bearer ${reviewerToken}`)
    .send({ decision: 'APPROVED' });

  await request(app)
    .post(`/api/v1/policy-versions/${versionId}/approvals`)
    .set('Authorization', `Bearer ${approverToken}`)
    .send({ decision: 'APPROVED' });

  return { policyId, versionId };
}

beforeAll(async () => {
  const d1 = await prisma.department.create({
    data: { name: `LC1-${randomUUID().slice(0, 8)}`, code: `LC1${randomUUID().slice(0, 5)}`.toUpperCase() },
  });
  const d2 = await prisma.department.create({
    data: { name: `LC2-${randomUUID().slice(0, 8)}`, code: `LC2${randomUUID().slice(0, 5)}`.toUpperCase() },
  });
  dept1Id = d1.id;
  dept2Id = d2.id;

  const cat = await prisma.policyCategory.create({
    data: { name: `LCCat-${randomUUID().slice(0, 8)}`, code: `LCC${randomUUID().slice(0, 5)}`.toUpperCase() },
  });
  categoryId = cat.id;

  const password = 'StrongPassword!123';
  const passwordHash = await argon2.hash(password);

  ({ id: govAdminId, token: govAdminToken } = await createUser('lcgov', ['GOVERNANCE_ADMIN', 'EMPLOYEE'], dept1Id, passwordHash, password));
  ({ id: ownerId, token: ownerToken } = await createUser('lcown', ['POLICY_OWNER', 'EMPLOYEE'], dept1Id, passwordHash, password));
  ({ id: reviewerId, token: reviewerToken } = await createUser('lcrev', ['REVIEWER', 'EMPLOYEE'], dept1Id, passwordHash, password));
  ({ id: approverId, token: approverToken } = await createUser('lcapp', ['APPROVER', 'EMPLOYEE'], dept1Id, passwordHash, password));
  ({ id: empDept1Id, token: empDept1Token } = await createUser('lcemp1', ['EMPLOYEE'], dept1Id, passwordHash, password));
  ({ id: empDept2Id, token: empDept2Token } = await createUser('lcemp2', ['EMPLOYEE'], dept2Id, passwordHash, password));
}, 30000);

afterAll(async () => {
  for (const pid of createdPolicyIds) {
    const versions = await prisma.policyVersion.findMany({ where: { policyId: pid }, select: { id: true } });
    const vIds = versions.map((v) => v.id);
    if (vIds.length > 0) {
      await prisma.policyAcknowledgment.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyAudienceMember.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyAudienceTarget.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyReview.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyApproval.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyVersion.deleteMany({ where: { id: { in: vIds } } }).catch(() => {});
    }
    await prisma.policy.deleteMany({ where: { id: pid } }).catch(() => {});
  }

  for (const uid of [govAdminId, ownerId, reviewerId, approverId, empDept1Id, empDept2Id]) {
    if (!uid) continue;
    await prisma.notification.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.userRole.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.refreshToken.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: uid } }).catch(() => {});
  }

  if (categoryId) await prisma.policyCategory.deleteMany({ where: { id: categoryId } }).catch(() => {});
  if (dept1Id) await prisma.department.deleteMany({ where: { id: dept1Id } }).catch(() => {});
  if (dept2Id) await prisma.department.deleteMany({ where: { id: dept2Id } }).catch(() => {});
  await prisma.$disconnect();
}, 30000);

describe('Policy Lifecycle: Publication, Scheduling, Archival & Acknowledgments', () => {
  it('publishes immediately, enforces department audience & duplicate ack prevention, then supersedes via scheduled v2', async () => {
    const { policyId, versionId: v1Id } = await createApprovedPolicy('POL-LC1');
    const todayIso = getOrgTodayDate('UTC').toISOString().slice(0, 10);

    // Owner cannot publish without policy:publish
    const unauthPub = await request(app)
      .post(`/api/v1/policy-versions/${v1Id}/publish`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        effectiveDate: todayIso,
        audienceTargets: [{ targetType: 'DEPARTMENT', departmentId: dept1Id }],
      });
    expect(unauthPub.status).toBe(403);

    // GovAdmin publishes v1 targeted to dept1 only
    const pub1 = await request(app)
      .post(`/api/v1/policy-versions/${v1Id}/publish`)
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({
        effectiveDate: todayIso,
        audienceTargets: [{ targetType: 'DEPARTMENT', departmentId: dept1Id }],
      });
    expect(pub1.status).toBe(200);
    expect(pub1.body.data.status).toBe('PUBLISHED');

    // Targeted employee sees v1 in my-pending
    const pending1 = await request(app)
      .get('/api/v1/acknowledgments/my-pending')
      .set('Authorization', `Bearer ${empDept1Token}`);
    expect(pending1.status).toBe(200);
    expect(pending1.body.data.some((p: { policyVersionId: string }) => p.policyVersionId === v1Id)).toBe(true);

    // Non-targeted employee (dept2) is forbidden from acknowledging
    const forbiddenAck = await request(app)
      .post(`/api/v1/policy-versions/${v1Id}/acknowledge`)
      .set('Authorization', `Bearer ${empDept2Token}`);
    expect(forbiddenAck.status).toBe(403);
    expect(forbiddenAck.body.error.code).toBe('NOT_IN_POLICY_AUDIENCE');

    // Targeted employee acknowledges v1 -> 201, duplicate -> 409
    const ack1 = await request(app)
      .post(`/api/v1/policy-versions/${v1Id}/acknowledge`)
      .set('Authorization', `Bearer ${empDept1Token}`);
    expect(ack1.status).toBe(201);

    const dupAck = await request(app)
      .post(`/api/v1/policy-versions/${v1Id}/acknowledge`)
      .set('Authorization', `Bearer ${empDept1Token}`);
    expect(dupAck.status).toBe(409);
    expect(dupAck.body.error.code).toBe('ALREADY_ACKNOWLEDGED');

    // Report endpoint shows acknowledgment
    const ackReport = await request(app)
      .get(`/api/v1/policy-versions/${v1Id}/acknowledgments`)
      .set('Authorization', `Bearer ${govAdminToken}`);
    expect(ackReport.status).toBe(200);
    expect(ackReport.body.data.acknowledgedCount).toBe(1);

    // Create & approve v2, schedule for future date, cancel schedule, then reschedule & run job
    const v2Res = await request(app)
      .post(`/api/v1/policies/${policyId}/versions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ content: 'Updated v2 content' });
    expect(v2Res.status).toBe(201);
    const v2Id = v2Res.body.data.id as string;

    await request(app)
      .post(`/api/v1/policy-versions/${v2Id}/submit-review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reviewerIds: [reviewerId], approverIds: [approverId] });
    await request(app)
      .post(`/api/v1/policy-versions/${v2Id}/reviews`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ decision: 'APPROVED' });
    await request(app)
      .post(`/api/v1/policy-versions/${v2Id}/approvals`)
      .set('Authorization', `Bearer ${approverToken}`)
      .send({ decision: 'APPROVED' });

    const futureDate = new Date(getOrgTodayDate('UTC'));
    futureDate.setUTCDate(futureDate.getUTCDate() + 5);
    const futureIso = futureDate.toISOString().slice(0, 10);

    const schedRes = await request(app)
      .post(`/api/v1/policy-versions/${v2Id}/publish`)
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({
        effectiveDate: futureIso,
        audienceTargets: [{ targetType: 'DEPARTMENT', departmentId: dept1Id }],
      });
    expect(schedRes.status).toBe(200);
    expect(schedRes.body.data.status).toBe('SCHEDULED_PUBLICATION');

    // v1 must still be PUBLISHED while v2 is SCHEDULED_PUBLICATION
    const v1Check = await prisma.policyVersion.findUnique({ where: { id: v1Id } });
    expect(v1Check?.status).toBe('PUBLISHED');

    // Cancel schedule -> APPROVED
    const cancelRes = await request(app)
      .post(`/api/v1/policy-versions/${v2Id}/cancel-schedule`)
      .set('Authorization', `Bearer ${govAdminToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('APPROVED');

    // Re-schedule for future, then simulate effectiveDate arriving & run scheduledPublication.job
    await request(app)
      .post(`/api/v1/policy-versions/${v2Id}/publish`)
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({
        effectiveDate: futureIso,
        audienceTargets: [{ targetType: 'DEPARTMENT', departmentId: dept1Id }],
      });

    await prisma.policyVersion.update({
      where: { id: v2Id },
      data: { effectiveDate: getOrgTodayDate('UTC') },
    });

    const jobRun1 = await runScheduledPublicationJob(prisma, 'UTC');
    expect(jobRun1.publishedVersionIds).toContain(v2Id);

    // Retry must be idempotent (0 processed for v2Id)
    const jobRun2 = await runScheduledPublicationJob(prisma, 'UTC');
    expect(jobRun2.publishedVersionIds).not.toContain(v2Id);

    const v1After = await prisma.policyVersion.findUnique({ where: { id: v1Id } });
    const v2After = await prisma.policyVersion.findUnique({ where: { id: v2Id } });
    expect(v1After?.status).toBe('SUPERSEDED');
    expect(v2After?.status).toBe('PUBLISHED');
  }, 15000);

  it('archives policy during IN_REVIEW, cancelling pending assignments and preserving audit log', async () => {
    const createRes = await request(app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        policyCode: `POL-ARC-${randomUUID().slice(0, 6).toUpperCase()}`,
        title: 'Obsolete Policy',
        categoryId,
        owningDepartmentId: dept1Id,
        summary: 'To be archived',
        content: 'Content',
      });
    const policyId = createRes.body.data.id as string;
    const versionId = createRes.body.data.versions[0].id as string;
    createdPolicyIds.push(policyId);

    await request(app)
      .post(`/api/v1/policy-versions/${versionId}/submit-review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reviewerIds: [reviewerId], approverIds: [approverId] });

    const archiveRes = await request(app)
      .post(`/api/v1/policies/${policyId}/archive`)
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({ reason: 'Superseded by corporate standard' });

    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.data.isArchived).toBe(true);
    expect(archiveRes.body.data.versions[0].status).toBe('ARCHIVED');

    const reviews = await prisma.policyReview.findMany({ where: { policyVersionId: versionId } });
    const approvals = await prisma.policyApproval.findMany({ where: { policyVersionId: versionId } });
    expect(reviews[0]?.assignmentStatus).toBe('CANCELLED');
    expect(approvals[0]?.assignmentStatus).toBe('CANCELLED');

    const audit = await prisma.auditLog.findFirst({
      where: { entityType: 'policy', entityId: policyId, action: 'POLICY_ARCHIVED' },
    });
    expect(audit).not.toBeNull();
  });

  it('enforces acknowledgment waiver (requiresAcknowledgment=false) on acknowledge and my-pending', async () => {
    const { versionId } = await createApprovedPolicy('POL-WAIVE');
    const todayIso = getOrgTodayDate('UTC').toISOString().slice(0, 10);

    const pubRes = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/publish`)
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({
        effectiveDate: todayIso,
        audienceTargets: [{ targetType: 'ALL_EMPLOYEES' }],
        requiresAcknowledgment: false,
        acknowledgmentWaiverReason: 'Typo correction only',
      });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.requiresAcknowledgment).toBe(false);

    const pending = await request(app)
      .get('/api/v1/acknowledgments/my-pending')
      .set('Authorization', `Bearer ${empDept1Token}`);
    expect(pending.body.data.some((p: { policyVersionId: string }) => p.policyVersionId === versionId)).toBe(false);

    const ackTry = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/acknowledge`)
      .set('Authorization', `Bearer ${empDept1Token}`);
    expect(ackTry.status).toBe(409);
    expect(ackTry.body.error.code).toBe('ACKNOWLEDGMENT_NOT_REQUIRED');
  });
});

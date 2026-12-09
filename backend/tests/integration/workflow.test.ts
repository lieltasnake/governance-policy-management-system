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
let categoryId = '';
let govAdminId = '';
let govAdminToken = '';
let ownerId = '';
let ownerToken = '';
let reviewer1Id = '';
let reviewer1Token = '';
let reviewer2Id = '';
let reviewer2Token = '';
let approver1Id = '';
let approver1Token = '';
let approver2Id = '';
let approver2Token = '';
let employeeId = '';
let employeeToken = '';

const createdPolicyIds: string[] = [];

async function createUser(prefix: string, roleNames: string[], passwordHash: string, password: string) {
  const email = `${prefix}-${randomUUID()}@gpms.local`;
  const user = await prisma.user.create({
    data: {
      employeeCode: `${prefix.toUpperCase()}-${randomUUID().slice(0, 8)}`,
      email,
      passwordHash,
      fullName: `${prefix} User`,
      departmentId: deptId,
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
      name: `WF-${randomUUID().slice(0, 8)}`,
      code: `WF${randomUUID().slice(0, 6)}`.toUpperCase(),
      isActive: true,
    },
  });
  deptId = dept.id;

  const cat = await prisma.policyCategory.create({
    data: {
      name: `WFCat-${randomUUID().slice(0, 8)}`,
      code: `WFC${randomUUID().slice(0, 6)}`.toUpperCase(),
      isActive: true,
    },
  });
  categoryId = cat.id;

  const password = 'StrongPassword!123';
  const passwordHash = await argon2.hash(password);

  ({ id: govAdminId, token: govAdminToken } = await createUser('gov', ['GOVERNANCE_ADMIN', 'EMPLOYEE'], passwordHash, password));
  ({ id: ownerId, token: ownerToken } = await createUser('own', ['POLICY_OWNER', 'EMPLOYEE'], passwordHash, password));
  ({ id: reviewer1Id, token: reviewer1Token } = await createUser('rev1', ['REVIEWER', 'EMPLOYEE'], passwordHash, password));
  ({ id: reviewer2Id, token: reviewer2Token } = await createUser('rev2', ['REVIEWER', 'EMPLOYEE'], passwordHash, password));
  ({ id: approver1Id, token: approver1Token } = await createUser('app1', ['APPROVER', 'EMPLOYEE'], passwordHash, password));
  ({ id: approver2Id, token: approver2Token } = await createUser('app2', ['APPROVER', 'EMPLOYEE'], passwordHash, password));
  ({ id: employeeId, token: employeeToken } = await createUser('emp', ['EMPLOYEE'], passwordHash, password));
}, 30000);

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

  for (const uid of [govAdminId, ownerId, reviewer1Id, reviewer2Id, approver1Id, approver2Id, employeeId]) {
    if (!uid) continue;
    await prisma.notification.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.userRole.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.refreshToken.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: uid } }).catch(() => {});
  }

  if (categoryId) await prisma.policyCategory.deleteMany({ where: { id: categoryId } }).catch(() => {});
  if (deptId) await prisma.department.deleteMany({ where: { id: deptId } }).catch(() => {});
  await prisma.$disconnect();
}, 30000);

describe('Policy Review and Approval Workflow API', () => {
  let policyId = '';
  let versionId = '';

  it('runs multi-round review -> revision -> reassignment -> approval workflow', async () => {
    // 1. Create policy + v1 DRAFT
    const createRes = await request(app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        policyCode: `POL-WF-${randomUUID().slice(0, 6).toUpperCase()}`,
        title: 'Data Privacy Policy',
        categoryId,
        owningDepartmentId: deptId,
        summary: 'Privacy controls',
        content: 'Initial privacy policy text.',
      });
    expect(createRes.status).toBe(201);
    policyId = createRes.body.data.id;
    versionId = createRes.body.data.versions[0].id;
    createdPolicyIds.push(policyId);

    // 2. Submit Round 1 with reviewer1, reviewer2 and approver1
    const submit1 = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/submit-review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reviewerIds: [reviewer1Id, reviewer2Id], approverIds: [approver1Id] });
    expect(submit1.status).toBe(200);
    expect(submit1.body.data.status).toBe('IN_REVIEW');
    expect(submit1.body.data.reviewRound).toBe(1);

    // Unauthorized user (EMPLOYEE) cannot submit review
    const unauthRev = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/reviews`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ decision: 'APPROVED' });
    expect(unauthRev.status).toBe(403);

    // Approver cannot approve while still IN_REVIEW
    const earlyApp = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/approvals`)
      .set('Authorization', `Bearer ${approver1Token}`)
      .send({ decision: 'APPROVED' });
    expect(earlyApp.status).toBe(409);
    expect(earlyApp.body.error.code).toBe('INVALID_WORKFLOW_TRANSITION');

    // 3. Round 1: reviewer1 requests changes -> REVISION_REQUIRED; reviewer2 & queued approver1 cancelled
    const rev1Changes = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/reviews`)
      .set('Authorization', `Bearer ${reviewer1Token}`)
      .send({ decision: 'CHANGES_REQUESTED', comments: 'Add retention period' });
    expect(rev1Changes.status).toBe(200);
    expect(rev1Changes.body.data.status).toBe('REVISION_REQUIRED');

    const r1Reviews = rev1Changes.body.data.reviews;
    const r2Row = r1Reviews.find((r: { reviewerId: string }) => r.reviewerId === reviewer2Id);
    expect(r2Row.assignmentStatus).toBe('CANCELLED');
    expect(rev1Changes.body.data.approvals[0].assignmentStatus).toBe('CANCELLED');

    // 4. Owner edits in REVISION_REQUIRED and resubmits Round 2 with reviewer1 + approver1
    const editRes = await request(app)
      .patch(`/api/v1/policy-versions/${versionId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ content: 'Updated privacy policy with 7-year retention period.' });
    expect(editRes.status).toBe(200);

    const submit2 = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/submit-review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reviewerIds: [reviewer1Id], approverIds: [approver1Id] });
    expect(submit2.status).toBe(200);
    expect(submit2.body.data.reviewRound).toBe(2);

    const round2Review = submit2.body.data.reviews.find(
      (r: { roundNumber: number; assignmentStatus: string }) =>
        r.roundNumber === 2 && r.assignmentStatus === 'ACTIVE',
    );
    const round2QueuedApproval = submit2.body.data.approvals.find(
      (a: { roundNumber: number; assignmentStatus: string }) =>
        a.roundNumber === 2 && a.assignmentStatus === 'QUEUED',
    );

    // 5. Reassign reviewer1 -> reviewer2 in Round 2
    const reassignRev = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/reviews/${round2Review.id}/reassign`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ newReviewerId: reviewer2Id, reason: 'Reviewer 1 on leave' });
    expect(reassignRev.status).toBe(200);

    // Reassign QUEUED approver1 -> approver2 by GOVERNANCE_ADMIN
    const reassignApp = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/approvals/${round2QueuedApproval.id}/reassign`)
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({ newApproverId: approver2Id, reason: 'Approver 1 unavailable' });
    expect(reassignApp.status).toBe(200);

    // 6. reviewer2 approves -> PENDING_APPROVAL, approver2 becomes ACTIVE
    const rev2Approve = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/reviews`)
      .set('Authorization', `Bearer ${reviewer2Token}`)
      .send({ decision: 'APPROVED', comments: 'Looks good now' });
    expect(rev2Approve.status).toBe(200);
    expect(rev2Approve.body.data.status).toBe('PENDING_APPROVAL');

    // Duplicate review decision rejected
    const dupRev = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/reviews`)
      .set('Authorization', `Bearer ${reviewer2Token}`)
      .send({ decision: 'APPROVED' });
    expect(dupRev.status).toBe(409);

    // Old approver1 cannot approve after reassignment
    const oldAppTry = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/approvals`)
      .set('Authorization', `Bearer ${approver1Token}`)
      .send({ decision: 'APPROVED' });
    expect(oldAppTry.status).toBe(403);
    expect(oldAppTry.body.error.code).toBe('APPROVAL_NOT_ASSIGNED');

    // 7. approver2 approves -> APPROVED
    const app2Approve = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/approvals`)
      .set('Authorization', `Bearer ${approver2Token}`)
      .send({ decision: 'APPROVED', comments: 'Approved for publication' });
    expect(app2Approve.status).toBe(200);
    expect(app2Approve.body.data.status).toBe('APPROVED');

    // Round 1 history is still preserved
    expect(
      app2Approve.body.data.reviews.some(
        (r: { roundNumber: number; decision: string }) =>
          r.roundNumber === 1 && r.decision === 'CHANGES_REQUESTED',
      ),
    ).toBe(true);

    // Audit log & notifications recorded
    const audits = await prisma.auditLog.findMany({
      where: { entityType: 'policy_version', entityId: versionId },
    });
    const actions = audits.map((a) => a.action);
    expect(actions).toContain('POLICY_REVIEW_CHANGES_REQUESTED');
    expect(actions).toContain('POLICY_REVIEW_REASSIGNED');
    expect(actions).toContain('POLICY_APPROVAL_REASSIGNED');
    expect(actions).toContain('POLICY_REVIEW_APPROVED');
    expect(actions).toContain('POLICY_APPROVAL_APPROVED');

    const ownerNotifs = await prisma.notification.findMany({
      where: { userId: ownerId, entityId: versionId },
    });
    expect(ownerNotifs.some((n) => n.type === 'POLICY_REVISION_REQUIRED')).toBe(true);
    expect(ownerNotifs.some((n) => n.type === 'POLICY_VERSION_APPROVED')).toBe(true);
  });
});

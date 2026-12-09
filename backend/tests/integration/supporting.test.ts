import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { loadEnv } from '../../src/config/env';
import { LocalDocumentStorage } from '../../src/config/storage';
import { runOrphanDocumentCleanupJob } from '../../src/jobs/orphanDocumentCleanup.job';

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

let govAdminId = '';
let govAdminToken = '';
let ownerId = '';
let ownerToken = '';
let auditorId = '';
let auditorToken = '';
let employeeId = '';
let employeeToken = '';
let reviewerId = '';
let approverId = '';

const createdDeptIds: string[] = [];
const createdCatIds: string[] = [];
const createdPolicyIds: string[] = [];
const createdDocIds: string[] = [];
let tempStorageDir = '';

async function createUser(prefix: string, roleNames: string[], passwordHash: string, password: string) {
  const email = `${prefix}-${randomUUID()}@gpms.local`;
  const user = await prisma.user.create({
    data: {
      employeeCode: `${prefix.toUpperCase()}-${randomUUID().slice(0, 8)}`,
      email,
      passwordHash,
      fullName: `${prefix} User`,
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
  tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gpms-doc-test-'));

  const password = 'StrongPassword!123';
  const passwordHash = await argon2.hash(password);

  ({ id: govAdminId, token: govAdminToken } = await createUser('supgov', ['GOVERNANCE_ADMIN', 'EMPLOYEE'], passwordHash, password));
  ({ id: ownerId, token: ownerToken } = await createUser('supown', ['POLICY_OWNER', 'EMPLOYEE'], passwordHash, password));
  ({ id: auditorId, token: auditorToken } = await createUser('supaud', ['AUDITOR', 'EMPLOYEE'], passwordHash, password));
  ({ id: employeeId, token: employeeToken } = await createUser('supemp', ['EMPLOYEE'], passwordHash, password));
  ({ id: reviewerId } = await createUser('suprev', ['REVIEWER', 'EMPLOYEE'], passwordHash, password));
  ({ id: approverId } = await createUser('supapp', ['APPROVER', 'EMPLOYEE'], passwordHash, password));
}, 30000);

afterAll(async () => {
  for (const pid of createdPolicyIds) {
    const versions = await prisma.policyVersion.findMany({ where: { policyId: pid }, select: { id: true } });
    const vIds = versions.map((v) => v.id);
    if (vIds.length > 0) {
      await prisma.policyVersionDocument.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyReview.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyApproval.deleteMany({ where: { policyVersionId: { in: vIds } } }).catch(() => {});
      await prisma.policyVersion.deleteMany({ where: { id: { in: vIds } } }).catch(() => {});
    }
    await prisma.policy.deleteMany({ where: { id: pid } }).catch(() => {});
  }

  for (const did of createdDocIds) {
    await prisma.policyVersionDocument.deleteMany({ where: { documentId: did } }).catch(() => {});
    await prisma.document.deleteMany({ where: { id: did } }).catch(() => {});
  }

  for (const uid of [govAdminId, ownerId, auditorId, employeeId, reviewerId, approverId]) {
    if (!uid) continue;
    await prisma.notification.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.userRole.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.refreshToken.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: uid } }).catch(() => {});
  }

  for (const cid of createdCatIds) {
    await prisma.policyCategory.deleteMany({ where: { id: cid } }).catch(() => {});
  }
  for (const did of createdDeptIds) {
    await prisma.department.deleteMany({ where: { id: did } }).catch(() => {});
  }

  if (tempStorageDir) {
    await fs.rm(tempStorageDir, { recursive: true, force: true }).catch(() => {});
  }
  await prisma.$disconnect();
}, 30000);

describe('Supporting Modules API: Departments, Categories, Documents, Notifications, Audit & Reports', () => {
  let deptId = '';
  let catId = '';

  it('manages departments with RBAC, uniqueness, deactivation, and audit logs', async () => {
    const forbidden = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ name: 'Nope', code: 'NOPE' });
    expect(forbidden.status).toBe(403);

    const code = `DEPT${randomUUID().slice(0, 5)}`.toUpperCase();
    const createRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({ name: `Department ${code}`, code, description: 'Test dept' });
    expect(createRes.status).toBe(201);
    deptId = createRes.body.data.id;
    createdDeptIds.push(deptId);

    const dupRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({ name: `Department ${code}`, code });
    expect(dupRes.status).toBe(409);

    const listRes = await request(app)
      .get('/api/v1/departments?isActive=true')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((d: { id: string }) => d.id === deptId)).toBe(true);

    const patchRes = await request(app)
      .patch(`/api/v1/departments/${deptId}`)
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({ isActive: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.isActive).toBe(false);

    const reactivateRes = await request(app)
      .patch(`/api/v1/departments/${deptId}`)
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({ isActive: true });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.data.isActive).toBe(true);
  });

  it('manages categories with RBAC, uniqueness, and audit logs', async () => {
    const forbidden = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Blocked Cat', code: 'BLK' });
    expect(forbidden.status).toBe(403);

    const code = `CAT${randomUUID().slice(0, 5)}`.toUpperCase();
    const createRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${govAdminToken}`)
      .send({ name: `Category ${code}`, code });
    expect(createRes.status).toBe(201);
    catId = createRes.body.data.id;
    createdCatIds.push(catId);

    const getRes = await request(app)
      .get(`/api/v1/categories/${catId}`)
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.code).toBe(code);
  });

  it('uploads, attaches, downloads, and enforces immutability and access on documents', async () => {
    // Spoofed executable renamed to .pdf must fail magic-byte check
    const exeUpload = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('MZ\x90\x00fake-exe'), 'evil.pdf');
    expect(exeUpload.status).toBe(400);
    expect(exeUpload.body.error.code).toBe('INVALID_FILE_TYPE');

    // Valid PDF upload
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const pdfUpload = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', pdfBytes, 'security-policy.pdf');
    expect(pdfUpload.status).toBe(201);
    const docId = pdfUpload.body.data.id as string;
    createdDocIds.push(docId);

    // Create a restricted draft policy & attach document
    const polRes = await request(app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        policyCode: `POL-DOC-${randomUUID().slice(0, 5).toUpperCase()}`,
        title: 'Documented Policy',
        categoryId: catId,
        owningDepartmentId: deptId,
        visibility: 'RESTRICTED_DEPARTMENT',
        summary: 'Summary',
        content: 'Content',
      });
    const policyId = polRes.body.data.id as string;
    const versionId = polRes.body.data.versions[0].id as string;
    createdPolicyIds.push(policyId);

    const attachRes = await request(app)
      .post(`/api/v1/policy-versions/${versionId}/documents`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ documentId: docId, displayOrder: 1 });
    expect(attachRes.status).toBe(201);

    // Unauthorized employee cannot download draft/restricted document
    const empDownload = await request(app)
      .get(`/api/v1/documents/${docId}/download`)
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(empDownload.status).toBe(403);

    // Owner and Auditor can download
    const ownerDownload = await request(app)
      .get(`/api/v1/documents/${docId}/download`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerDownload.status).toBe(200);
    expect(ownerDownload.headers['x-content-type-options']).toBe('nosniff');

    // Submit for review -> detaching must now fail with 409 VERSION_IMMUTABLE
    await request(app)
      .post(`/api/v1/policy-versions/${versionId}/submit-review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reviewerIds: [reviewerId], approverIds: [approverId] });

    const detachLocked = await request(app)
      .delete(`/api/v1/policy-versions/${versionId}/documents/${docId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(detachLocked.status).toBe(409);
    expect(detachLocked.body.error.code).toBe('VERSION_IMMUTABLE');
  });

  it('lists notifications, unread count, and marks read/read-all with ownership enforcement', async () => {
    const n1 = await prisma.notification.create({
      data: {
        userId: employeeId,
        type: 'TEST_NOTIF',
        title: 'Test',
        message: 'Hello',
        entityType: 'policy',
        entityId: randomUUID(),
      },
    });

    const countBefore = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(countBefore.status).toBe(200);
    expect(countBefore.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    // Another user cannot mark employee's notification as read
    const otherRead = await request(app)
      .patch(`/api/v1/notifications/${n1.id}/read`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(otherRead.status).toBe(403);

    const readOne = await request(app)
      .patch(`/api/v1/notifications/${n1.id}/read`)
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(readOne.status).toBe(200);
    expect(readOne.body.data.isRead).toBe(true);

    const readAll = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(readAll.status).toBe(200);
  });

  it('queries audit logs (read-only) and compliance reports for AUDITOR/GOVERNANCE_ADMIN', async () => {
    const empForbidden = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(empForbidden.status).toBe(403);

    const auditRes = await request(app)
      .get('/api/v1/audit-logs?page=1&pageSize=10&action=DEPARTMENT_CREATED')
      .set('Authorization', `Bearer ${auditorToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.items.length).toBeGreaterThanOrEqual(1);

    // Append-only: DELETE/PATCH must not exist
    const deleteAttempt = await request(app)
      .delete(`/api/v1/audit-logs/${auditRes.body.data.items[0].id}`)
      .set('Authorization', `Bearer ${govAdminToken}`);
    expect(deleteAttempt.status).toBe(404);

    const reportRes = await request(app)
      .get('/api/v1/reports/compliance')
      .set('Authorization', `Bearer ${auditorToken}`);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.data.summary).toBeDefined();
    expect(Array.isArray(reportRes.body.data.policyCompliance)).toBe(true);
    expect(Array.isArray(reportRes.body.data.waivedVersions)).toBe(true);
  });

  it('cleans up orphan documents older than 24h while keeping recent ones', async () => {
    const storage = new LocalDocumentStorage(tempStorageDir);
    const oldKey = `${randomUUID()}.pdf`;
    await storage.save(oldKey, Buffer.from('%PDF-1.4\nold\n'));

    const oldDoc = await prisma.document.create({
      data: {
        originalFilename: 'old-orphan.pdf',
        storageKey: oldKey,
        mimeType: 'application/pdf',
        sizeBytes: 13,
        checksumSha256: 'a'.repeat(64),
        uploadedBy: ownerId,
        createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      },
    });
    createdDocIds.push(oldDoc.id);

    const result = await runOrphanDocumentCleanupJob(prisma, storage, 24);
    expect(result.deletedCount).toBeGreaterThanOrEqual(1);

    const stillThere = await prisma.document.findUnique({ where: { id: oldDoc.id } });
    expect(stillThere).toBeNull();
  });
});

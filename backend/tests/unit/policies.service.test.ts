import { PolicyVersionStatus, PolicyVisibility } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PoliciesService } from '../../src/modules/policies/policies.service';

function makeRepo(overrides: Record<string, unknown> = {}) {
  return {
    list: vi.fn(),
    findById: vi.fn(),
    findByPolicyCode: vi.fn(),
    listVersionsByPolicyId: vi.fn(),
    findVersionById: vi.fn(),
    findUserAccessContext: vi.fn(),
    findCategoryById: vi.fn(),
    findDepartmentById: vi.fn(),
    findUsersWithRolesByIds: vi.fn(),
    isUserAudienceMember: vi.fn(),
    ...overrides,
  };
}

function makePrisma(txOverrides: Record<string, unknown> = {}) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    policy: { create: vi.fn().mockResolvedValue({ id: 'pol-1', policyCode: 'POL-001', title: 'Leave' }), update: vi.fn() },
    policyVersion: {
      create: vi.fn().mockResolvedValue({ id: 'ver-1', versionNumber: 1, versionLabel: '1.0' }),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    policyReview: { createMany: vi.fn() },
    policyApproval: { createMany: vi.fn() },
    notification: { createMany: vi.fn() },
    auditLog: { create: vi.fn() },
    ...txOverrides,
  };
  return {
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    _tx: tx,
  } as unknown as { $transaction: ReturnType<typeof vi.fn>; _tx: typeof tx };
}

const ownerActor = {
  id: 'owner-1',
  email: 'owner@gpms.local',
  roles: ['POLICY_OWNER', 'EMPLOYEE'],
  permissions: ['policy:read', 'policy:create', 'policy:edit', 'policy:submit_review'],
};

describe('PoliciesService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects creating a policy with duplicate policyCode', async () => {
    const repo = makeRepo({ findByPolicyCode: vi.fn().mockResolvedValue({ id: 'existing' }) });
    const svc = new PoliciesService(makePrisma() as never, repo as never);

    await expect(
      svc.create(
        {
          policyCode: 'POL-SEC-001',
          title: 'Security Policy',
          categoryId: 'cat-1',
          owningDepartmentId: 'dept-1',
          visibility: PolicyVisibility.PUBLIC_INTERNAL,
          reviewFrequencyMonths: 12,
          summary: 'Summary',
          content: 'Content',
          acknowledgmentDueDays: 30,
        },
        ownerActor,
      ),
    ).rejects.toMatchObject({ code: 'POLICY_CODE_CONFLICT' });
  });

  it('rejects editing a version that is already IN_REVIEW (immutability)', async () => {
    const repo = makeRepo({
      findVersionById: vi.fn().mockResolvedValue({
        id: 'ver-1',
        status: PolicyVersionStatus.IN_REVIEW,
        policy: { ownerId: 'owner-1', isArchived: false },
      }),
    });
    const svc = new PoliciesService(makePrisma() as never, repo as never);

    await expect(
      svc.updateVersion('ver-1', { title: 'Updated' }, ownerActor),
    ).rejects.toMatchObject({ code: 'VERSION_IMMUTABLE' });
  });

  it('rejects submitForReview when a user is both reviewer and approver', async () => {
    const repo = makeRepo({
      findVersionById: vi.fn().mockResolvedValue({
        id: 'ver-1',
        versionLabel: '1.0',
        status: PolicyVersionStatus.DRAFT,
        createdBy: 'owner-1',
        reviews: [],
        approvals: [],
        policy: { policyCode: 'POL-1', ownerId: 'owner-1', isArchived: false },
      }),
    });
    const svc = new PoliciesService(makePrisma() as never, repo as never);

    await expect(
      svc.submitForReview(
        'ver-1',
        { reviewerIds: ['user-a'], approverIds: ['user-a'] },
        ownerActor,
      ),
    ).rejects.toMatchObject({ code: 'REVIEWER_APPROVER_OVERLAP' });
  });

  it('rejects submitForReview when policy owner is assigned as reviewer or approver (SoD)', async () => {
    const repo = makeRepo({
      findVersionById: vi.fn().mockResolvedValue({
        id: 'ver-1',
        versionLabel: '1.0',
        status: PolicyVersionStatus.DRAFT,
        createdBy: 'owner-1',
        reviews: [],
        approvals: [],
        policy: { policyCode: 'POL-1', ownerId: 'owner-1', isArchived: false },
      }),
    });
    const svc = new PoliciesService(makePrisma() as never, repo as never);

    await expect(
      svc.submitForReview(
        'ver-1',
        { reviewerIds: ['rev-1'], approverIds: ['owner-1'] },
        ownerActor,
      ),
    ).rejects.toMatchObject({ code: 'SEPARATION_OF_DUTIES_VIOLATION' });
  });

  it('creates IN_REVIEW reviews and QUEUED approvals on valid submitForReview', async () => {
    const updatedVersion = {
      id: 'ver-1',
      status: PolicyVersionStatus.IN_REVIEW,
      reviewRound: 1,
    };
    const findVersionById = vi
      .fn()
      .mockResolvedValueOnce({
        id: 'ver-1',
        versionLabel: '1.0',
        status: PolicyVersionStatus.DRAFT,
        createdBy: 'owner-1',
        reviews: [],
        approvals: [],
        policy: { policyCode: 'POL-1', ownerId: 'owner-1', isArchived: false },
      })
      .mockResolvedValueOnce(updatedVersion);

    const repo = makeRepo({
      findVersionById,
      findUsersWithRolesByIds: vi.fn().mockResolvedValue([
        { id: 'rev-1', email: 'rev@gpms.local', fullName: 'Rev', isActive: true, userRoles: [{ role: { name: 'REVIEWER' } }] },
        { id: 'app-1', email: 'app@gpms.local', fullName: 'App', isActive: true, userRoles: [{ role: { name: 'APPROVER' } }] },
      ]),
    });

    const prisma = makePrisma({
      policyVersion: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ver-1',
          title: 'Leave Policy',
          content: 'Full policy text',
          status: PolicyVersionStatus.DRAFT,
          reviewRound: 0,
          documents: [],
        }),
        update: vi.fn(),
      },
    });

    const svc = new PoliciesService(prisma as never, repo as never);
    const res = await svc.submitForReview(
      'ver-1',
      { reviewerIds: ['rev-1'], approverIds: ['app-1'] },
      ownerActor,
    );

    expect(res.status).toBe(PolicyVersionStatus.IN_REVIEW);
    expect(prisma._tx.policyReview.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          policyVersionId: 'ver-1',
          roundNumber: 1,
          reviewerId: 'rev-1',
          assignmentStatus: 'ACTIVE',
          decision: 'PENDING',
        }),
      ],
    });
    expect(prisma._tx.policyApproval.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          policyVersionId: 'ver-1',
          roundNumber: 1,
          approverId: 'app-1',
          assignmentStatus: 'QUEUED',
          decision: 'PENDING',
        }),
      ],
    });
    expect(prisma._tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'POLICY_VERSION_SUBMITTED_FOR_REVIEW' }),
      }),
    );
  });
});

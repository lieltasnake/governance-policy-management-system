import { PolicyVersionStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PolicyWorkflowService } from '../../src/modules/policies/workflow.service';

const reviewerActor = {
  id: 'rev-1',
  email: 'rev1@gpms.local',
  roles: ['REVIEWER', 'EMPLOYEE'],
  permissions: ['policy:read', 'policy:review'],
};

const approverActor = {
  id: 'app-1',
  email: 'app1@gpms.local',
  roles: ['APPROVER', 'EMPLOYEE'],
  permissions: ['policy:read', 'policy:approve'],
};

function makeTx(overrides: Record<string, unknown> = {}) {
  return {
    $queryRaw: vi.fn().mockResolvedValue([]),
    policyVersion: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    policyReview: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    policyApproval: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
    },
    notification: {
      create: vi.fn(),
      createMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    ...overrides,
  };
}

describe('PolicyWorkflowService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('transitions IN_REVIEW -> PENDING_APPROVAL and activates QUEUED approvals when last reviewer approves', async () => {
    const tx = makeTx({
      policyVersion: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ver-1',
          versionLabel: '1.0',
          status: PolicyVersionStatus.IN_REVIEW,
          reviewRound: 1,
          createdBy: 'owner-1',
          policy: { id: 'pol-1', policyCode: 'POL-1', ownerId: 'owner-1', isArchived: false },
        }),
        update: vi.fn(),
      },
      policyReview: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'rev-row-1',
          decision: 'PENDING',
          assignmentStatus: 'ACTIVE',
        }),
        update: vi.fn(),
        findMany: vi.fn().mockResolvedValue([{ id: 'rev-row-1', decision: 'APPROVED' }]),
        updateMany: vi.fn(),
        create: vi.fn(),
      },
      policyApproval: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([{ id: 'app-row-1', approverId: 'app-1' }]),
        updateMany: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
      },
    });

    const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<void>) => fn(tx)) };
    const repo = { findVersionById: vi.fn().mockResolvedValue({ id: 'ver-1', status: 'PENDING_APPROVAL' }) };

    const svc = new PolicyWorkflowService(prisma as never, repo as never);
    const res = await svc.submitReviewDecision('ver-1', { decision: 'APPROVED' }, reviewerActor);

    expect(res.status).toBe('PENDING_APPROVAL');
    expect(tx.policyVersion.update).toHaveBeenCalledWith({
      where: { id: 'ver-1' },
      data: { status: PolicyVersionStatus.PENDING_APPROVAL },
    });
    expect(tx.policyApproval.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['app-row-1'] } },
      data: expect.objectContaining({ assignmentStatus: 'ACTIVE' }),
    });
    expect(tx.notification.createMany).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'POLICY_REVIEW_APPROVED' }),
      }),
    );
  });

  it('cancels remaining PENDING reviews and QUEUED approvals when CHANGES_REQUESTED is submitted', async () => {
    const tx = makeTx({
      policyVersion: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ver-1',
          versionLabel: '1.0',
          status: PolicyVersionStatus.IN_REVIEW,
          reviewRound: 1,
          createdBy: 'owner-1',
          policy: { id: 'pol-1', policyCode: 'POL-1', ownerId: 'owner-1', isArchived: false },
        }),
        update: vi.fn(),
      },
      policyReview: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'rev-row-1',
          decision: 'PENDING',
          assignmentStatus: 'ACTIVE',
        }),
        update: vi.fn(),
        updateMany: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
      },
    });

    const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<void>) => fn(tx)) };
    const repo = { findVersionById: vi.fn().mockResolvedValue({ id: 'ver-1', status: 'REVISION_REQUIRED' }) };

    const svc = new PolicyWorkflowService(prisma as never, repo as never);
    await svc.submitReviewDecision(
      'ver-1',
      { decision: 'CHANGES_REQUESTED', comments: 'Please clarify section 3.' },
      reviewerActor,
    );

    expect(tx.policyVersion.update).toHaveBeenCalledWith({
      where: { id: 'ver-1' },
      data: { status: PolicyVersionStatus.REVISION_REQUIRED },
    });
    expect(tx.policyReview.updateMany).toHaveBeenCalledWith({
      where: {
        policyVersionId: 'ver-1',
        roundNumber: 1,
        assignmentStatus: 'ACTIVE',
        decision: 'PENDING',
      },
      data: { assignmentStatus: 'CANCELLED' },
    });
    expect(tx.policyApproval.updateMany).toHaveBeenCalledWith({
      where: {
        policyVersionId: 'ver-1',
        roundNumber: 1,
        assignmentStatus: { in: ['QUEUED', 'ACTIVE'] },
        decision: 'PENDING',
      },
      data: { assignmentStatus: 'CANCELLED' },
    });
  });

  it('rejects duplicate review decision in the same round', async () => {
    const tx = makeTx({
      policyVersion: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ver-1',
          status: PolicyVersionStatus.IN_REVIEW,
          reviewRound: 1,
          policy: { ownerId: 'owner-1', isArchived: false },
        }),
      },
      policyReview: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'rev-row-1',
          decision: 'APPROVED',
          assignmentStatus: 'ACTIVE',
        }),
      },
    });

    const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<void>) => fn(tx)) };
    const svc = new PolicyWorkflowService(prisma as never, {} as never);

    await expect(
      svc.submitReviewDecision('ver-1', { decision: 'APPROVED' }, reviewerActor),
    ).rejects.toMatchObject({ code: 'REVIEW_ALREADY_SUBMITTED' });
  });

  it('blocks owner from approving their own policy version (SoD defense-in-depth)', async () => {
    const tx = makeTx({
      policyVersion: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ver-1',
          status: PolicyVersionStatus.PENDING_APPROVAL,
          reviewRound: 1,
          createdBy: 'app-1',
          policy: { ownerId: 'app-1', isArchived: false },
        }),
      },
    });

    const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<void>) => fn(tx)) };
    const svc = new PolicyWorkflowService(prisma as never, {} as never);

    await expect(
      svc.submitApprovalDecision('ver-1', { decision: 'APPROVED' }, approverActor),
    ).rejects.toMatchObject({ code: 'SEPARATION_OF_DUTIES_VIOLATION' });
  });

  it('blocks a user who reviewed a version from approving it', async () => {
    const tx = makeTx({
      policyVersion: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ver-1',
          status: PolicyVersionStatus.PENDING_APPROVAL,
          reviewRound: 1,
          createdBy: 'owner-1',
          policy: { ownerId: 'owner-1', isArchived: false },
        }),
      },
      policyReview: {
        findFirst: vi.fn().mockResolvedValue({ id: 'rev-1' }),
      },
    });

    const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<void>) => fn(tx)) };
    const svc = new PolicyWorkflowService(prisma as never, {} as never);

    await expect(
      svc.submitApprovalDecision('ver-1', { decision: 'APPROVED' }, approverActor),
    ).rejects.toMatchObject({ code: 'REVIEWER_APPROVER_OVERLAP' });
  });
});

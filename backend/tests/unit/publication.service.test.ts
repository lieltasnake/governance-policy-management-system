import { PolicyVersionStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runScheduledPublicationJob } from '../../src/jobs/scheduledPublication.job';
import { PolicyPublicationService, getOrgTodayDate } from '../../src/modules/policies/publication.service';

const govAdminActor = {
  id: 'gov-1',
  email: 'gov@gpms.local',
  roles: ['GOVERNANCE_ADMIN', 'EMPLOYEE'],
  permissions: ['policy:read_all', 'policy:publish', 'policy:archive'],
};

describe('PolicyPublicationService & scheduledPublication.job', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects publishing with past effectiveDate', async () => {
    const svc = new PolicyPublicationService({} as never, {} as never);
    await expect(
      svc.publish(
        'ver-1',
        {
          effectiveDate: '2020-01-01',
          audienceTargets: [{ targetType: 'ALL_EMPLOYEES' }],
          requiresAcknowledgment: true,
        },
        govAdminActor,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_EFFECTIVE_DATE' });
  });

  it('rejects publishing a non-APPROVED version', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      policyVersion: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ policyId: 'pol-1' })
          .mockResolvedValueOnce({
            id: 'ver-1',
            policyId: 'pol-1',
            status: PolicyVersionStatus.DRAFT,
            policy: { id: 'pol-1', isArchived: false },
          }),
      },
    };

    const prisma = {
      department: { findMany: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<void>) => fn(tx)),
    };
    const svc = new PolicyPublicationService(prisma as never, {} as never);
    const todayIso = getOrgTodayDate('UTC').toISOString().slice(0, 10);

    await expect(
      svc.publish(
        'ver-1',
        {
          effectiveDate: todayIso,
          audienceTargets: [{ targetType: 'ALL_EMPLOYEES' }],
          requiresAcknowledgment: true,
        },
        govAdminActor,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_WORKFLOW_TRANSITION' });
  });

  it('scheduledPublication.job isolates per-version failures and continues batch', async () => {
    const prisma = {
      policyVersion: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'ver-fail', policyId: 'pol-1', versionLabel: '1.0', policy: { policyCode: 'POL-1' } },
          { id: 'ver-ok', policyId: 'pol-2', versionLabel: '1.0', policy: { policyCode: 'POL-2' } },
        ]),
      },
      user: { findMany: vi.fn().mockResolvedValue([{ id: 'gov-1' }]) },
      notification: { createMany: vi.fn() },
      $transaction: vi
        .fn()
        .mockRejectedValueOnce(new Error('Transient lock timeout'))
        .mockImplementationOnce(async (fn: (tx: unknown) => Promise<void>) => {
          const tx = {
            $queryRaw: vi.fn().mockResolvedValue([]),
            policyVersion: {
              findUnique: vi
                .fn()
                .mockResolvedValueOnce({ policyId: 'pol-2' })
                .mockResolvedValueOnce({
                  id: 'ver-ok',
                  policyId: 'pol-2',
                  versionLabel: '1.0',
                  status: PolicyVersionStatus.SCHEDULED_PUBLICATION,
                  effectiveDate: new Date('2026-12-09T00:00:00.000Z'),
                  acknowledgmentDueDays: 30,
                  requiresAcknowledgment: true,
                  scheduledBy: 'gov-1',
                  policy: {
                    id: 'pol-2',
                    policyCode: 'POL-2',
                    ownerId: 'owner-1',
                    isArchived: false,
                    reviewFrequencyMonths: 12,
                  },
                  audienceTargets: [{ targetType: 'ALL_EMPLOYEES', departmentId: null }],
                }),
              updateMany: vi.fn(),
              update: vi.fn(),
            },
            policy: { update: vi.fn() },
            user: { findMany: vi.fn().mockResolvedValue([{ id: 'emp-1', departmentId: null }]) },
            policyAudienceMember: { createMany: vi.fn() },
            notification: { createMany: vi.fn() },
            auditLog: { create: vi.fn() },
          };
          return fn(tx);
        }),
    };

    const result = await runScheduledPublicationJob(prisma as never, 'UTC');
    expect(result.processed).toBe(2);
    expect(result.publishedVersionIds).toEqual(['ver-ok']);
    expect(result.failed).toEqual([{ versionId: 'ver-fail', error: 'Transient lock timeout' }]);
    expect(prisma.notification.createMany).toHaveBeenCalledTimes(1);
  });
});

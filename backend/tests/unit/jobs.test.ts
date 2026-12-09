import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runOrphanDocumentCleanupJob } from '../../src/jobs/orphanDocumentCleanup.job';
import { runReviewReminderJob } from '../../src/jobs/reviewReminder.job';
import { getOrgTodayDate } from '../../src/modules/policies/publication.service';

describe('Background Jobs: reviewReminder & orphanDocumentCleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runReviewReminderJob sends reminder once and skips duplicate retry via P2002', async () => {
    const today = getOrgTodayDate('UTC');
    const dueIn5Days = new Date(today.getTime() + 5 * 24 * 60 * 60 * 1000);

    const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
      code: 'P2002',
      clientVersion: '6.19.3',
    });

    let callCount = 0;
    const tx = {
      policyReviewReminder: {
        create: vi.fn(async () => {
          callCount += 1;
          if (callCount > 1) throw p2002;
          return { id: 'rem-1' };
        }),
      },
      user: { findMany: vi.fn().mockResolvedValue([{ id: 'gov-1' }]) },
      notification: { createMany: vi.fn() },
    };

    const prisma = {
      policy: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'pol-1',
            policyCode: 'POL-SEC-001',
            title: 'Security Policy',
            ownerId: 'owner-1',
            nextReviewDate: dueIn5Days,
          },
        ]),
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<boolean>) => fn(tx)),
    };

    const first = await runReviewReminderJob(prisma as never, {
      orgTimezone: 'UTC',
      overdueIntervalDays: 7,
    });
    expect(first.remindersSent).toBe(1);
    expect(first.skippedDuplicate).toBe(0);
    expect(tx.notification.createMany).toHaveBeenCalledTimes(1);

    const retry = await runReviewReminderJob(prisma as never, {
      orgTimezone: 'UTC',
      overdueIntervalDays: 7,
    });
    expect(retry.remindersSent).toBe(0);
    expect(retry.skippedDuplicate).toBe(1);
    // Still only 1 notification batch total
    expect(tx.notification.createMany).toHaveBeenCalledTimes(1);
  });

  it('runOrphanDocumentCleanupJob deletes DB row atomically before deleting storage blob', async () => {
    const storage = {
      save: vi.fn(),
      getReadStream: vi.fn(),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    const prisma = {
      document: {
        findMany: vi.fn().mockResolvedValue([
          { id: '11111111-1111-4111-8111-111111111111' },
          { id: '22222222-2222-4222-8222-222222222222' },
        ]),
      },
      $queryRaw: vi
        .fn()
        // First candidate deleted
        .mockResolvedValueOnce([{ storage_key: '11111111-1111-4111-8111-111111111111.pdf' }])
        // Second candidate attached concurrently (0 rows returned)
        .mockResolvedValueOnce([]),
    };

    const res = await runOrphanDocumentCleanupJob(prisma as never, storage, 24);
    expect(res.candidates).toBe(2);
    expect(res.deletedCount).toBe(1);
    expect(storage.delete).toHaveBeenCalledTimes(1);
    expect(storage.delete).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111.pdf');
  });
});

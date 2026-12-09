import { PrismaClient } from '@prisma/client';
import { logger } from '../config/logger';
import { documentStorage } from '../config/storage';
import { runOrphanDocumentCleanupJob } from './orphanDocumentCleanup.job';
import { runReviewReminderJob } from './reviewReminder.job';
import { runScheduledPublicationJob } from './scheduledPublication.job';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface JobSchedulerHandle {
  stop: () => void;
}

function createGuardedJob(name: string, fn: () => Promise<unknown>): () => void {
  let running = false;
  return () => {
    if (running) {
      logger.warn({ job: name }, 'Skipping job run because previous run is still in progress');
      return;
    }
    running = true;
    fn()
      .then((result) => {
        logger.info({ job: name, result }, 'Background job completed');
      })
      .catch((err) => {
        logger.error({ err, job: name }, 'Background job failed');
      })
      .finally(() => {
        running = false;
      });
  };
}

/**
 * Starts periodic background jobs with overlap protection.
 * Returns a handle whose stop() clears all timers on graceful shutdown.
 */
export function startBackgroundJobs(prisma: PrismaClient): JobSchedulerHandle {
  const runScheduledPub = createGuardedJob('scheduledPublication', () =>
    runScheduledPublicationJob(prisma),
  );
  const runReminders = createGuardedJob('reviewReminder', () =>
    runReviewReminderJob(prisma),
  );
  const runOrphanCleanup = createGuardedJob('orphanDocumentCleanup', () =>
    runOrphanDocumentCleanupJob(prisma, documentStorage, 24),
  );

  const timers: NodeJS.Timeout[] = [
    setInterval(runScheduledPub, FIFTEEN_MINUTES_MS),
    setInterval(runReminders, TWENTY_FOUR_HOURS_MS),
    setInterval(runOrphanCleanup, TWENTY_FOUR_HOURS_MS),
  ];

  for (const t of timers) {
    t.unref();
  }

  logger.info('GPMS background job scheduler started');

  return {
    stop: () => {
      for (const t of timers) {
        clearInterval(t);
      }
      logger.info('GPMS background job scheduler stopped');
    },
  };
}

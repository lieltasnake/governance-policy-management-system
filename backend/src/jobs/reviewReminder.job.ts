import { PolicyVersionStatus, Prisma, PrismaClient, ReminderType } from '@prisma/client';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { getOrgTodayDate } from '../modules/policies/publication.service';

const IN_FLIGHT_STATUSES: PolicyVersionStatus[] = [
  PolicyVersionStatus.DRAFT,
  PolicyVersionStatus.IN_REVIEW,
  PolicyVersionStatus.REVISION_REQUIRED,
  PolicyVersionStatus.PENDING_APPROVAL,
  PolicyVersionStatus.APPROVED,
  PolicyVersionStatus.SCHEDULED_PUBLICATION,
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface ReviewReminderJobOptions {
  orgTimezone?: string;
  overdueIntervalDays?: number;
}

export interface ReviewReminderJobResult {
  evaluated: number;
  remindersSent: number;
  skippedDuplicate: number;
  failedPolicyIds: string[];
}

function classifyReminder(
  daysUntilReview: number,
  reviewCycleIso: string,
  overdueIntervalDays: number,
): { reminderType: ReminderType; periodKey: string; label: string } | null {
  if (daysUntilReview <= 0) {
    const overdueDays = Math.abs(daysUntilReview);
    const bucket = Math.floor(overdueDays / overdueIntervalDays);
    return {
      reminderType: ReminderType.OVERDUE_PERIODIC,
      periodKey: `${reviewCycleIso}:OVERDUE_PERIODIC:B${bucket}`,
      label: `overdue for periodic review (due ${reviewCycleIso})`,
    };
  }
  if (daysUntilReview <= 7) {
    return {
      reminderType: ReminderType.DUE_7_DAYS,
      periodKey: `${reviewCycleIso}:DUE_7_DAYS`,
      label: `due for periodic review in ${daysUntilReview} day(s) (${reviewCycleIso})`,
    };
  }
  if (daysUntilReview <= 30) {
    return {
      reminderType: ReminderType.DUE_30_DAYS,
      periodKey: `${reviewCycleIso}:DUE_30_DAYS`,
      label: `due for periodic review in ${daysUntilReview} day(s) (${reviewCycleIso})`,
    };
  }
  return null;
}

/**
 * Checks non-archived published policies approaching or past next_review_date
 * (with no newer in-flight version) and creates deduplicated notifications
 * guarded by policy_review_reminders(policy_id, review_cycle_date, period_key).
 */
export async function runReviewReminderJob(
  prisma: PrismaClient,
  options: ReviewReminderJobOptions = {},
): Promise<ReviewReminderJobResult> {
  const today = getOrgTodayDate(options.orgTimezone ?? env.ORG_TIMEZONE);
  const overdueIntervalDays = Math.max(
    1,
    options.overdueIntervalDays ?? env.OVERDUE_REMINDER_INTERVAL_DAYS,
  );

  const horizon = new Date(today.getTime() + 30 * MS_PER_DAY);

  const candidates = await prisma.policy.findMany({
    where: {
      isArchived: false,
      nextReviewDate: { not: null, lte: horizon },
      versions: {
        some: { status: PolicyVersionStatus.PUBLISHED },
        none: { status: { in: IN_FLIGHT_STATUSES } },
      },
    },
    select: {
      id: true,
      policyCode: true,
      title: true,
      ownerId: true,
      nextReviewDate: true,
    },
  });

  let remindersSent = 0;
  let skippedDuplicate = 0;
  const failedPolicyIds: string[] = [];

  for (const policy of candidates) {
    if (!policy.nextReviewDate) continue;

    const reviewCycleIso = policy.nextReviewDate.toISOString().slice(0, 10);
    const daysUntilReview = Math.round(
      (policy.nextReviewDate.getTime() - today.getTime()) / MS_PER_DAY,
    );

    const classification = classifyReminder(daysUntilReview, reviewCycleIso, overdueIntervalDays);
    if (!classification) continue;

    try {
      const inserted = await prisma.$transaction(async (tx) => {
        try {
          await tx.policyReviewReminder.create({
            data: {
              policyId: policy.id,
              reviewCycleDate: policy.nextReviewDate!,
              reminderType: classification.reminderType,
              periodKey: classification.periodKey,
            },
          });
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            return false;
          }
          throw err;
        }

        const admins = await tx.user.findMany({
          where: {
            isActive: true,
            userRoles: { some: { role: { name: 'GOVERNANCE_ADMIN' } } },
          },
          select: { id: true },
        });
        const recipients = new Set<string>([policy.ownerId, ...admins.map((a) => a.id)]);

        if (recipients.size > 0) {
          await tx.notification.createMany({
            data: [...recipients].map((userId) => ({
              userId,
              type: 'POLICY_REVIEW_REMINDER',
              title: 'Policy periodic review reminder',
              message: `${policy.policyCode} (${policy.title}) is ${classification.label}.`,
              entityType: 'policy',
              entityId: policy.id,
            })),
          });
        }
        return true;
      });

      if (inserted) {
        remindersSent += 1;
      } else {
        skippedDuplicate += 1;
      }
    } catch (err) {
      failedPolicyIds.push(policy.id);
      logger.error({ err, policyId: policy.id }, 'Failed to process review reminder');
    }
  }

  return {
    evaluated: candidates.length,
    remindersSent,
    skippedDuplicate,
    failedPolicyIds,
  };
}

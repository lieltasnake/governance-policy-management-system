import { AuditActorType, PolicyVersionStatus, PrismaClient } from '@prisma/client';
import { logger } from '../config/logger';
import { executeAtomicPublication, getOrgTodayDate } from '../modules/policies/publication.service';

export interface ScheduledPublicationJobResult {
  processed: number;
  publishedVersionIds: string[];
  failed: Array<{ versionId: string; error: string }>;
}

/**
 * Finds all SCHEDULED_PUBLICATION versions whose effectiveDate <= org_today
 * and publishes each in its own isolated transaction. Safe to retry.
 */
export async function runScheduledPublicationJob(
  prisma: PrismaClient,
  orgTimezone?: string,
): Promise<ScheduledPublicationJobResult> {
  const today = getOrgTodayDate(orgTimezone);

  const dueVersions = await prisma.policyVersion.findMany({
    where: {
      status: PolicyVersionStatus.SCHEDULED_PUBLICATION,
      effectiveDate: { lte: today },
      policy: { isArchived: false },
    },
    select: {
      id: true,
      policyId: true,
      versionLabel: true,
      policy: { select: { policyCode: true } },
    },
    orderBy: [{ effectiveDate: 'asc' }, { createdAt: 'asc' }],
  });

  const publishedVersionIds: string[] = [];
  const failed: Array<{ versionId: string; error: string }> = [];

  for (const item of dueVersions) {
    try {
      await prisma.$transaction(async (tx) => {
        await executeAtomicPublication(tx, {
          versionId: item.id,
          expectedStatus: PolicyVersionStatus.SCHEDULED_PUBLICATION,
          actorType: AuditActorType.SYSTEM_JOB,
          actorId: null,
          actorEmail: null,
        });
      });
      publishedVersionIds.push(item.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown scheduled publication error';
      failed.push({ versionId: item.id, error: message });
      logger.error(
        { err, versionId: item.id, policyCode: item.policy.policyCode },
        'Scheduled publication failed for policy version',
      );

      // Alert Governance Admins without aborting remaining due publications
      try {
        const admins = await prisma.user.findMany({
          where: {
            isActive: true,
            userRoles: { some: { role: { name: 'GOVERNANCE_ADMIN' } } },
          },
          select: { id: true },
        });
        if (admins.length > 0) {
          await prisma.notification.createMany({
            data: admins.map((a) => ({
              userId: a.id,
              type: 'SCHEDULED_PUBLICATION_FAILED',
              title: 'Scheduled publication failed',
              message: `Scheduled publication failed for ${item.policy.policyCode} (${item.versionLabel}): ${message}`,
              entityType: 'policy_version',
              entityId: item.id,
            })),
          });
        }
      } catch (notifyErr) {
        logger.error({ err: notifyErr, versionId: item.id }, 'Failed to notify admins of job failure');
      }
    }
  }

  return {
    processed: dueVersions.length,
    publishedVersionIds,
    failed,
  };
}

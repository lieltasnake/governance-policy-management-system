import { AuditActorType, PolicyVersionStatus, Prisma, PrismaClient } from '@prisma/client';
import { ConflictError, NotFoundError, ValidationError } from '../../common/errors/appError';
import { env } from '../../config/env';
import type { Actor } from '../users/users.service';
import type { ArchivePolicyBody, PublishVersionBody } from './dtos/policy.dto';
import { PoliciesRepository } from './policies.repository';

export function getOrgTodayDate(timeZone: string = env.ORG_TIMEZONE): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return new Date(`${y}-${m}-${d}T00:00:00.000Z`);
}

function parseIsoDateUtc(isoDate: string): Date {
  const parsed = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== isoDate) {
    throw new ValidationError(
      `Invalid calendar date: ${isoDate}`,
      [{ field: 'effectiveDate', message: 'Invalid calendar date' }],
      'INVALID_DATE',
    );
  }
  return parsed;
}

function addDays(date: Date, days: number): Date {
  const out = new Date(date);
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

function addMonths(date: Date, months: number): Date {
  const out = new Date(date);
  const targetMonth = out.getUTCMonth() + months;
  out.setUTCMonth(targetMonth);
  return out;
}

/**
 * Shared atomic publication executor used by both immediate publish and
 * scheduledPublication.job.ts. Assumes the caller holds a transaction and
 * will lock the parent Policy row first.
 */
export async function executeAtomicPublication(
  tx: Prisma.TransactionClient,
  params: {
    versionId: string;
    expectedStatus: PolicyVersionStatus;
    actorType: AuditActorType;
    actorId: string | null;
    actorEmail: string | null;
  },
): Promise<void> {
  const versionMeta = await tx.policyVersion.findUnique({
    where: { id: params.versionId },
    select: { policyId: true },
  });
  if (!versionMeta) {
    throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
  }

  // Lock parent policy row first to serialize publication per policy
  await tx.$queryRaw`SELECT id FROM policies WHERE id = ${versionMeta.policyId}::uuid FOR UPDATE`;

  const version = await tx.policyVersion.findUnique({
    where: { id: params.versionId },
    include: {
      policy: {
        select: {
          id: true,
          policyCode: true,
          ownerId: true,
          isArchived: true,
          reviewFrequencyMonths: true,
        },
      },
      audienceTargets: true,
    },
  });

  if (!version) {
    throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
  }
  if (version.policy.isArchived) {
    throw new ConflictError('Cannot publish an archived policy', 'POLICY_ARCHIVED');
  }
  if (version.status !== params.expectedStatus) {
    throw new ConflictError(
      `Cannot publish version in ${version.status} status`,
      'INVALID_WORKFLOW_TRANSITION',
    );
  }
  if (!version.effectiveDate) {
    throw new ValidationError('effectiveDate is required for publication', undefined, 'MISSING_EFFECTIVE_DATE');
  }

  const now = new Date();

  // Supersede any existing PUBLISHED version for this policy
  await tx.policyVersion.updateMany({
    where: {
      policyId: version.policyId,
      status: PolicyVersionStatus.PUBLISHED,
    },
    data: { status: PolicyVersionStatus.SUPERSEDED },
  });

  // Publish this version
  await tx.policyVersion.update({
    where: { id: params.versionId },
    data: {
      status: PolicyVersionStatus.PUBLISHED,
      publishedBy: params.actorId ?? version.scheduledBy ?? null,
      publishedAt: now,
    },
  });

  // Update next_review_date on parent policy
  const nextReviewDate = addMonths(version.effectiveDate, version.policy.reviewFrequencyMonths);
  await tx.policy.update({
    where: { id: version.policyId },
    data: { nextReviewDate },
  });

  // Materialize immutable audience snapshot into policy_audience_members
  const targetsAll = version.audienceTargets.some((t) => t.targetType === 'ALL_EMPLOYEES');
  const deptIds = version.audienceTargets
    .filter((t) => t.targetType === 'DEPARTMENT' && t.departmentId)
    .map((t) => t.departmentId!);

  const targetUsers = await tx.user.findMany({
    where: {
      isActive: true,
      ...(targetsAll ? {} : { departmentId: { in: deptIds } }),
    },
    select: { id: true, departmentId: true },
  });

  const dueDate = version.requiresAcknowledgment
    ? addDays(version.effectiveDate, version.acknowledgmentDueDays)
    : null;

  if (targetUsers.length > 0) {
    await tx.policyAudienceMember.createMany({
      data: targetUsers.map((u) => ({
        policyVersionId: params.versionId,
        userId: u.id,
        departmentIdSnapshot: u.departmentId,
        sourceType: 'PUBLICATION_SNAPSHOT',
        dueDate,
      })),
      skipDuplicates: true,
    });
  }

  // Deduplicated notifications to targeted employees + policy owner
  const recipientIds = new Set<string>([version.policy.ownerId, ...targetUsers.map((u) => u.id)]);
  if (recipientIds.size > 0) {
    await tx.notification.createMany({
      data: [...recipientIds].map((userId) => ({
        userId,
        type: 'POLICY_PUBLISHED',
        title: 'Policy published',
        message: `${version.policy.policyCode} (${version.versionLabel}) is now published.`,
        entityType: 'policy_version',
        entityId: params.versionId,
      })),
    });
  }

  await tx.auditLog.create({
    data: {
      actorType: params.actorType,
      actorId: params.actorId,
      actorEmailSnapshot: params.actorEmail,
      action: 'POLICY_VERSION_PUBLISHED',
      entityType: 'policy_version',
      entityId: params.versionId,
      beforeState: { status: params.expectedStatus } as Prisma.InputJsonValue,
      afterState: {
        status: PolicyVersionStatus.PUBLISHED,
        effectiveDate: version.effectiveDate.toISOString().slice(0, 10),
        requiresAcknowledgment: version.requiresAcknowledgment,
        audienceCount: targetUsers.length,
        nextReviewDate: nextReviewDate.toISOString().slice(0, 10),
      } as Prisma.InputJsonValue,
    },
  });
}

export class PolicyPublicationService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly repo: PoliciesRepository,
  ) {}

  async publish(versionId: string, body: PublishVersionBody, actor: Actor) {
    const effectiveDate = parseIsoDateUtc(body.effectiveDate);
    const expiryDate = body.expiryDate ? parseIsoDateUtc(body.expiryDate) : null;
    const today = getOrgTodayDate();

    if (effectiveDate < today) {
      throw new ValidationError(
        'effectiveDate cannot be in the past',
        [{ field: 'effectiveDate', message: 'Effective date must be today or in the future' }],
        'INVALID_EFFECTIVE_DATE',
      );
    }

    // Validate department targets exist and are active
    const deptIds = [
      ...new Set(
        body.audienceTargets
          .filter((t) => t.targetType === 'DEPARTMENT' && t.departmentId)
          .map((t) => t.departmentId!),
      ),
    ];

    if (deptIds.length > 0) {
      const depts = await this.prisma.department.findMany({
        where: { id: { in: deptIds } },
        select: { id: true, isActive: true },
      });
      if (depts.length !== deptIds.length) {
        throw new ValidationError(
          'One or more target departments not found',
          [{ field: 'audienceTargets', message: 'Invalid departmentId' }],
          'INVALID_DEPARTMENT',
        );
      }
      if (depts.some((d) => !d.isActive)) {
        throw new ConflictError('Cannot target an inactive department', 'INACTIVE_DEPARTMENT');
      }
    }

    const isImmediate = effectiveDate.getTime() === today.getTime();
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const versionMeta = await tx.policyVersion.findUnique({
        where: { id: versionId },
        select: { policyId: true },
      });
      if (!versionMeta) {
        throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
      }

      await tx.$queryRaw`SELECT id FROM policies WHERE id = ${versionMeta.policyId}::uuid FOR UPDATE`;

      const version = await tx.policyVersion.findUnique({
        where: { id: versionId },
        include: {
          policy: { select: { id: true, policyCode: true, ownerId: true, isArchived: true } },
        },
      });
      if (!version) {
        throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
      }
      if (version.policy.isArchived) {
        throw new ConflictError('Cannot publish an archived policy', 'POLICY_ARCHIVED');
      }
      if (version.status !== PolicyVersionStatus.APPROVED) {
        throw new ConflictError(
          `Only APPROVED versions can be published (current status: ${version.status})`,
          'INVALID_WORKFLOW_TRANSITION',
        );
      }

      if (!isImmediate) {
        const existingScheduled = await tx.policyVersion.findFirst({
          where: {
            policyId: version.policyId,
            status: PolicyVersionStatus.SCHEDULED_PUBLICATION,
          },
          select: { id: true },
        });
        if (existingScheduled) {
          throw new ConflictError(
            'Another version is already scheduled for publication on this policy',
            'SCHEDULED_PUBLICATION_EXISTS',
          );
        }
      }

      // Persist audience targets and publication/waiver metadata
      await tx.policyAudienceTarget.deleteMany({ where: { policyVersionId: versionId } });
      await tx.policyAudienceTarget.createMany({
        data: body.audienceTargets.map((t) => ({
          policyVersionId: versionId,
          targetType: t.targetType,
          departmentId: t.targetType === 'DEPARTMENT' ? t.departmentId! : null,
        })),
      });

      await tx.policyVersion.update({
        where: { id: versionId },
        data: {
          effectiveDate,
          expiryDate,
          requiresAcknowledgment: body.requiresAcknowledgment,
          acknowledgmentWaiverReason: body.requiresAcknowledgment
            ? null
            : body.acknowledgmentWaiverReason!,
          acknowledgmentWaivedBy: body.requiresAcknowledgment ? null : actor.id,
          acknowledgmentWaivedAt: body.requiresAcknowledgment ? null : now,
          ...(isImmediate
            ? {}
            : {
                status: PolicyVersionStatus.SCHEDULED_PUBLICATION,
                scheduledBy: actor.id,
                scheduledAt: now,
              }),
        },
      });

      if (!body.requiresAcknowledgment) {
        await tx.auditLog.create({
          data: {
            actorType: AuditActorType.USER,
            actorId: actor.id,
            actorEmailSnapshot: actor.email,
            action: 'POLICY_ACKNOWLEDGMENT_WAIVED',
            entityType: 'policy_version',
            entityId: versionId,
            afterState: {
              requiresAcknowledgment: false,
              reason: body.acknowledgmentWaiverReason,
            } as Prisma.InputJsonValue,
          },
        });
      }

      if (isImmediate) {
        await executeAtomicPublication(tx, {
          versionId,
          expectedStatus: PolicyVersionStatus.APPROVED,
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmail: actor.email,
        });
      } else {
        await tx.notification.create({
          data: {
            userId: version.policy.ownerId,
            type: 'POLICY_PUBLICATION_SCHEDULED',
            title: 'Policy publication scheduled',
            message: `${version.policy.policyCode} (${version.versionLabel}) is scheduled for publication on ${body.effectiveDate}.`,
            entityType: 'policy_version',
            entityId: versionId,
          },
        });

        await tx.auditLog.create({
          data: {
            actorType: AuditActorType.USER,
            actorId: actor.id,
            actorEmailSnapshot: actor.email,
            action: 'POLICY_VERSION_SCHEDULED',
            entityType: 'policy_version',
            entityId: versionId,
            beforeState: { status: PolicyVersionStatus.APPROVED } as Prisma.InputJsonValue,
            afterState: {
              status: PolicyVersionStatus.SCHEDULED_PUBLICATION,
              effectiveDate: body.effectiveDate,
              requiresAcknowledgment: body.requiresAcknowledgment,
            } as Prisma.InputJsonValue,
          },
        });
      }
    });

    const updated = await this.repo.findVersionById(versionId);
    if (!updated) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return updated;
  }

  async cancelSchedule(versionId: string, actor: Actor) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM policy_versions WHERE id = ${versionId}::uuid FOR UPDATE`;

      const version = await tx.policyVersion.findUnique({
        where: { id: versionId },
        include: {
          policy: { select: { id: true, policyCode: true, ownerId: true, isArchived: true } },
        },
      });
      if (!version) {
        throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
      }
      if (version.status !== PolicyVersionStatus.SCHEDULED_PUBLICATION) {
        throw new ConflictError(
          `Cannot cancel schedule when version is in ${version.status} status`,
          'INVALID_WORKFLOW_TRANSITION',
        );
      }

      await tx.policyAudienceTarget.deleteMany({ where: { policyVersionId: versionId } });

      await tx.policyVersion.update({
        where: { id: versionId },
        data: {
          status: PolicyVersionStatus.APPROVED,
          effectiveDate: null,
          expiryDate: null,
          scheduledBy: null,
          scheduledAt: null,
          requiresAcknowledgment: true,
          acknowledgmentWaiverReason: null,
          acknowledgmentWaivedBy: null,
          acknowledgmentWaivedAt: null,
        },
      });

      await tx.notification.create({
        data: {
          userId: version.policy.ownerId,
          type: 'POLICY_SCHEDULE_CANCELLED',
          title: 'Scheduled publication cancelled',
          message: `Scheduled publication for ${version.policy.policyCode} (${version.versionLabel}) was cancelled.`,
          entityType: 'policy_version',
          entityId: versionId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_SCHEDULE_CANCELLED',
          entityType: 'policy_version',
          entityId: versionId,
          beforeState: {
            status: PolicyVersionStatus.SCHEDULED_PUBLICATION,
            effectiveDate: version.effectiveDate?.toISOString().slice(0, 10) ?? null,
          } as Prisma.InputJsonValue,
          afterState: {
            status: PolicyVersionStatus.APPROVED,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findVersionById(versionId);
    if (!updated) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return updated;
  }

  async archivePolicy(policyId: string, body: ArchivePolicyBody, actor: Actor) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM policies WHERE id = ${policyId}::uuid FOR UPDATE`;

      const policy = await tx.policy.findUnique({
        where: { id: policyId },
        select: { id: true, policyCode: true, ownerId: true, isArchived: true },
      });
      if (!policy) {
        throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
      }
      if (policy.isArchived) {
        throw new ConflictError('Policy is already archived', 'POLICY_ARCHIVED');
      }

      const now = new Date();
      await tx.policy.update({
        where: { id: policyId },
        data: {
          isArchived: true,
          archivedAt: now,
          archivedBy: actor.id,
          archiveReason: body.reason,
        },
      });

      const nonTerminalVersions = await tx.policyVersion.findMany({
        where: {
          policyId,
          status: {
            notIn: [PolicyVersionStatus.SUPERSEDED, PolicyVersionStatus.ARCHIVED],
          },
        },
        select: { id: true },
      });

      const nonTerminalIds = nonTerminalVersions.map((v) => v.id);
      const notifyUserIds = new Set<string>([policy.ownerId]);

      if (nonTerminalIds.length > 0) {
        await tx.policyVersion.updateMany({
          where: { id: { in: nonTerminalIds } },
          data: { status: PolicyVersionStatus.ARCHIVED },
        });

        const pendingReviews = await tx.policyReview.findMany({
          where: {
            policyVersionId: { in: nonTerminalIds },
            assignmentStatus: 'ACTIVE',
            decision: 'PENDING',
          },
          select: { id: true, reviewerId: true },
        });
        for (const r of pendingReviews) notifyUserIds.add(r.reviewerId);

        await tx.policyReview.updateMany({
          where: {
            policyVersionId: { in: nonTerminalIds },
            assignmentStatus: 'ACTIVE',
            decision: 'PENDING',
          },
          data: { assignmentStatus: 'CANCELLED' },
        });

        const pendingApprovals = await tx.policyApproval.findMany({
          where: {
            policyVersionId: { in: nonTerminalIds },
            assignmentStatus: { in: ['QUEUED', 'ACTIVE'] },
            decision: 'PENDING',
          },
          select: { id: true, approverId: true },
        });
        for (const a of pendingApprovals) notifyUserIds.add(a.approverId);

        await tx.policyApproval.updateMany({
          where: {
            policyVersionId: { in: nonTerminalIds },
            assignmentStatus: { in: ['QUEUED', 'ACTIVE'] },
            decision: 'PENDING',
          },
          data: { assignmentStatus: 'CANCELLED' },
        });
      }

      if (notifyUserIds.size > 0) {
        await tx.notification.createMany({
          data: [...notifyUserIds].map((userId) => ({
            userId,
            type: 'POLICY_ARCHIVED',
            title: 'Policy archived',
            message: `${policy.policyCode} has been archived (${body.reason}).`,
            entityType: 'policy',
            entityId: policyId,
          })),
        });
      }

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_ARCHIVED',
          entityType: 'policy',
          entityId: policyId,
          beforeState: { isArchived: false } as Prisma.InputJsonValue,
          afterState: {
            isArchived: true,
            reason: body.reason,
            archivedVersionIds: nonTerminalIds,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findById(policyId);
    if (!updated) throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    return updated;
  }
}

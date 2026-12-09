import { AuditActorType, PolicyVersionStatus, Prisma, PrismaClient } from '@prisma/client';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../common/errors/appError';
import { getOrgTodayDate } from '../policies/publication.service';
import type { Actor } from '../users/users.service';

export class AcknowledgmentsService {
  constructor(private readonly prisma: PrismaClient) {}

  async acknowledge(
    versionId: string,
    actor: Actor,
    context: { ipAddress: string; userAgent: string | null },
  ) {
    const today = getOrgTodayDate();

    try {
      return await this.prisma.$transaction(async (tx) => {
        const version = await tx.policyVersion.findUnique({
          where: { id: versionId },
          include: {
            policy: { select: { id: true, policyCode: true, isArchived: true } },
          },
        });

        if (!version) {
          throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
        }
        if (version.policy.isArchived) {
          throw new ConflictError('Archived policies cannot be acknowledged', 'POLICY_ARCHIVED');
        }
        if (version.status !== PolicyVersionStatus.PUBLISHED) {
          throw new ConflictError(
            'Only published policy versions can be acknowledged',
            'POLICY_NOT_PUBLISHED',
          );
        }
        if (!version.requiresAcknowledgment) {
          throw new ConflictError(
            'Acknowledgment has been waived for this policy version',
            'ACKNOWLEDGMENT_NOT_REQUIRED',
          );
        }
        if (version.effectiveDate && version.effectiveDate > today) {
          throw new ConflictError(
            'Policy cannot be acknowledged before its effective date',
            'POLICY_NOT_YET_EFFECTIVE',
          );
        }

        const audienceMember = await tx.policyAudienceMember.findUnique({
          where: {
            policyVersionId_userId: {
              policyVersionId: versionId,
              userId: actor.id,
            },
          },
        });

        if (!audienceMember) {
          throw new ForbiddenError(
            'You are not in the target audience for this policy version',
            'NOT_IN_POLICY_AUDIENCE',
          );
        }

        const existingAck = await tx.policyAcknowledgment.findUnique({
          where: {
            policyVersionId_userId: {
              policyVersionId: versionId,
              userId: actor.id,
            },
          },
        });

        if (existingAck) {
          throw new ConflictError(
            'You have already acknowledged this policy version',
            'ALREADY_ACKNOWLEDGED',
          );
        }

        const ack = await tx.policyAcknowledgment.create({
          data: {
            policyVersionId: versionId,
            userId: actor.id,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          },
        });

        await tx.auditLog.create({
          data: {
            actorType: AuditActorType.USER,
            actorId: actor.id,
            actorEmailSnapshot: actor.email,
            action: 'POLICY_ACKNOWLEDGED',
            entityType: 'policy_version',
            entityId: versionId,
            ipAddress: context.ipAddress,
            afterState: {
              acknowledgmentId: ack.id,
              policyCode: version.policy.policyCode,
              versionLabel: version.versionLabel,
              acknowledgedAt: ack.acknowledgedAt.toISOString(),
            } as Prisma.InputJsonValue,
          },
        });

        return ack;
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictError(
          'You have already acknowledged this policy version',
          'ALREADY_ACKNOWLEDGED',
        );
      }
      throw err;
    }
  }

  async getMyPending(actor: Actor) {
    const today = getOrgTodayDate();

    const pending = await this.prisma.policyAudienceMember.findMany({
      where: {
        userId: actor.id,
        acknowledgment: null,
        policyVersion: {
          status: PolicyVersionStatus.PUBLISHED,
          requiresAcknowledgment: true,
          policy: { isArchived: false },
          OR: [{ effectiveDate: null }, { effectiveDate: { lte: today } }],
        },
      },
      include: {
        policyVersion: {
          select: {
            id: true,
            versionNumber: true,
            versionLabel: true,
            title: true,
            summary: true,
            effectiveDate: true,
            publishedAt: true,
            policy: {
              select: {
                id: true,
                policyCode: true,
                title: true,
                category: { select: { id: true, name: true, code: true } },
                owningDepartment: { select: { id: true, name: true, code: true } },
              },
            },
          },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { addedAt: 'desc' }],
    });

    return pending.map((item) => ({
      audienceMemberId: item.id,
      policyVersionId: item.policyVersionId,
      dueDate: item.dueDate,
      isOverdue: Boolean(item.dueDate && item.dueDate < today),
      sourceType: item.sourceType,
      addedAt: item.addedAt,
      policyVersion: item.policyVersion,
    }));
  }

  async listForVersion(versionId: string, actor: Actor) {
    const version = await this.prisma.policyVersion.findUnique({
      where: { id: versionId },
      select: {
        id: true,
        versionLabel: true,
        status: true,
        requiresAcknowledgment: true,
        acknowledgmentWaiverReason: true,
        policy: { select: { id: true, policyCode: true, ownerId: true } },
      },
    });

    if (!version) {
      throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    }

    const canReadAll = actor.permissions.includes('policy:read_all');
    if (!canReadAll && version.policy.ownerId !== actor.id) {
      throw new ForbiddenError(
        'Only Governance Admin, Auditor, or the policy owner can view acknowledgment records',
        'FORBIDDEN',
      );
    }

    const members = await this.prisma.policyAudienceMember.findMany({
      where: { policyVersionId: versionId },
      include: {
        user: { select: { id: true, fullName: true, email: true, employeeCode: true, isActive: true } },
        departmentSnapshot: { select: { id: true, name: true, code: true } },
        acknowledgment: { select: { id: true, acknowledgedAt: true } },
      },
      orderBy: [{ addedAt: 'asc' }],
    });

    const acknowledgedCount = members.filter((m) => m.acknowledgment !== null).length;

    return {
      policyVersionId: version.id,
      policyCode: version.policy.policyCode,
      versionLabel: version.versionLabel,
      status: version.status,
      requiresAcknowledgment: version.requiresAcknowledgment,
      acknowledgmentWaiverReason: version.acknowledgmentWaiverReason,
      totalTargeted: members.length,
      acknowledgedCount,
      pendingCount: version.requiresAcknowledgment ? members.length - acknowledgedCount : 0,
      members: members.map((m) => ({
        userId: m.userId,
        user: m.user,
        departmentSnapshot: m.departmentSnapshot,
        sourceType: m.sourceType,
        dueDate: m.dueDate,
        acknowledged: m.acknowledgment !== null,
        acknowledgedAt: m.acknowledgment?.acknowledgedAt ?? null,
      })),
    };
  }
}

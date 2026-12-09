import { AuditActorType, PolicyVersionStatus, Prisma, PrismaClient } from '@prisma/client';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../common/errors/appError';
import type { Actor } from '../users/users.service';
import type {
  ReassignApproverBody,
  ReassignReviewerBody,
  SubmitApprovalDecisionBody,
  SubmitReviewDecisionBody,
} from './dtos/policy.dto';
import { PoliciesRepository } from './policies.repository';

export class PolicyWorkflowService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly repo: PoliciesRepository,
  ) {}

  async submitReviewDecision(
    versionId: string,
    body: SubmitReviewDecisionBody,
    actor: Actor,
  ) {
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
      if (version.policy.isArchived) {
        throw new ConflictError('Archived policies cannot be reviewed', 'POLICY_ARCHIVED');
      }
      if (version.status !== PolicyVersionStatus.IN_REVIEW) {
        throw new ConflictError(
          `Cannot submit review decision when version is in ${version.status} status`,
          'INVALID_WORKFLOW_TRANSITION',
        );
      }

      const review = await tx.policyReview.findFirst({
        where: {
          policyVersionId: versionId,
          roundNumber: version.reviewRound,
          reviewerId: actor.id,
          assignmentStatus: 'ACTIVE',
        },
      });

      if (!review) {
        throw new ForbiddenError(
          'You do not have an active review assignment for this policy version',
          'REVIEW_NOT_ASSIGNED',
        );
      }

      if (review.decision !== 'PENDING') {
        throw new ConflictError(
          'You have already submitted your review decision for this round',
          'REVIEW_ALREADY_SUBMITTED',
        );
      }

      const now = new Date();
      await tx.policyReview.update({
        where: { id: review.id },
        data: {
          decision: body.decision,
          comments: body.comments ?? null,
          reviewedAt: now,
        },
      });

      if (body.decision === 'CHANGES_REQUESTED') {
        await tx.policyVersion.update({
          where: { id: versionId },
          data: { status: PolicyVersionStatus.REVISION_REQUIRED },
        });

        // HIGH-01: Cancel all remaining PENDING (ACTIVE & QUEUED) assignments in this round
        await tx.policyReview.updateMany({
          where: {
            policyVersionId: versionId,
            roundNumber: version.reviewRound,
            assignmentStatus: 'ACTIVE',
            decision: 'PENDING',
          },
          data: { assignmentStatus: 'CANCELLED' },
        });

        await tx.policyApproval.updateMany({
          where: {
            policyVersionId: versionId,
            roundNumber: version.reviewRound,
            assignmentStatus: { in: ['QUEUED', 'ACTIVE'] },
            decision: 'PENDING',
          },
          data: { assignmentStatus: 'CANCELLED' },
        });

        await tx.notification.create({
          data: {
            userId: version.policy.ownerId,
            type: 'POLICY_REVISION_REQUIRED',
            title: 'Policy revision required',
            message: `Changes were requested on ${version.policy.policyCode} (${version.versionLabel}).`,
            entityType: 'policy_version',
            entityId: versionId,
          },
        });

        await tx.auditLog.create({
          data: {
            actorType: AuditActorType.USER,
            actorId: actor.id,
            actorEmailSnapshot: actor.email,
            action: 'POLICY_REVIEW_CHANGES_REQUESTED',
            entityType: 'policy_version',
            entityId: versionId,
            beforeState: {
              status: PolicyVersionStatus.IN_REVIEW,
              roundNumber: version.reviewRound,
            } as Prisma.InputJsonValue,
            afterState: {
              status: PolicyVersionStatus.REVISION_REQUIRED,
              roundNumber: version.reviewRound,
              reviewId: review.id,
              decision: body.decision,
            } as Prisma.InputJsonValue,
          },
        });

        return;
      }

      // APPROVED: check if all active reviewers in this round have approved
      const activeReviews = await tx.policyReview.findMany({
        where: {
          policyVersionId: versionId,
          roundNumber: version.reviewRound,
          assignmentStatus: 'ACTIVE',
        },
        select: { id: true, decision: true },
      });

      const allReviewsApproved =
        activeReviews.length > 0 && activeReviews.every((r) => r.decision === 'APPROVED');

      let nextStatus: PolicyVersionStatus = PolicyVersionStatus.IN_REVIEW;
      if (allReviewsApproved) {
        nextStatus = PolicyVersionStatus.PENDING_APPROVAL;

        await tx.policyVersion.update({
          where: { id: versionId },
          data: { status: PolicyVersionStatus.PENDING_APPROVAL },
        });

        const queuedApprovals = await tx.policyApproval.findMany({
          where: {
            policyVersionId: versionId,
            roundNumber: version.reviewRound,
            assignmentStatus: 'QUEUED',
          },
          select: { id: true, approverId: true },
        });

        if (queuedApprovals.length > 0) {
          await tx.policyApproval.updateMany({
            where: {
              id: { in: queuedApprovals.map((a) => a.id) },
            },
            data: {
              assignmentStatus: 'ACTIVE',
              activatedAt: now,
            },
          });

          await tx.notification.createMany({
            data: queuedApprovals.map((a) => ({
              userId: a.approverId,
              type: 'POLICY_APPROVAL_REQUESTED',
              title: 'Policy approval requested',
              message: `${version.policy.policyCode} (${version.versionLabel}) passed review and awaits your approval.`,
              entityType: 'policy_version',
              entityId: versionId,
            })),
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_REVIEW_APPROVED',
          entityType: 'policy_version',
          entityId: versionId,
          beforeState: {
            status: PolicyVersionStatus.IN_REVIEW,
            roundNumber: version.reviewRound,
          } as Prisma.InputJsonValue,
          afterState: {
            status: nextStatus,
            roundNumber: version.reviewRound,
            reviewId: review.id,
            decision: body.decision,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findVersionById(versionId);
    if (!updated) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return updated;
  }

  async submitApprovalDecision(
    versionId: string,
    body: SubmitApprovalDecisionBody,
    actor: Actor,
  ) {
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
      if (version.policy.isArchived) {
        throw new ConflictError('Archived policies cannot be approved', 'POLICY_ARCHIVED');
      }
      if (version.status !== PolicyVersionStatus.PENDING_APPROVAL) {
        throw new ConflictError(
          `Cannot submit approval decision when version is in ${version.status} status`,
          'INVALID_WORKFLOW_TRANSITION',
        );
      }

      // Defense-in-depth Separation of Duties & Reviewer/Approver Disjointness
      if (actor.id === version.policy.ownerId || actor.id === version.createdBy) {
        throw new ForbiddenError(
          'Policy owner or version creator cannot approve their own version',
          'SEPARATION_OF_DUTIES_VIOLATION',
        );
      }

      const priorReview = await tx.policyReview.findFirst({
        where: {
          policyVersionId: versionId,
          reviewerId: actor.id,
          assignmentStatus: { not: 'CANCELLED' },
        },
        select: { id: true },
      });
      if (priorReview) {
        throw new ForbiddenError(
          'A user who reviewed this policy version cannot approve it',
          'REVIEWER_APPROVER_OVERLAP',
        );
      }

      const approval = await tx.policyApproval.findFirst({
        where: {
          policyVersionId: versionId,
          roundNumber: version.reviewRound,
          approverId: actor.id,
          assignmentStatus: 'ACTIVE',
        },
      });

      if (!approval) {
        throw new ForbiddenError(
          'You do not have an active approval assignment for this policy version',
          'APPROVAL_NOT_ASSIGNED',
        );
      }

      if (approval.decision !== 'PENDING') {
        throw new ConflictError(
          'You have already submitted your approval decision for this round',
          'APPROVAL_ALREADY_SUBMITTED',
        );
      }

      const now = new Date();
      await tx.policyApproval.update({
        where: { id: approval.id },
        data: {
          decision: body.decision,
          comments: body.comments ?? null,
          decidedAt: now,
        },
      });

      if (body.decision === 'REJECTED') {
        await tx.policyVersion.update({
          where: { id: versionId },
          data: { status: PolicyVersionStatus.REVISION_REQUIRED },
        });

        // HIGH-01: Cancel all remaining PENDING (ACTIVE) approvals in this round
        await tx.policyApproval.updateMany({
          where: {
            policyVersionId: versionId,
            roundNumber: version.reviewRound,
            assignmentStatus: 'ACTIVE',
            decision: 'PENDING',
          },
          data: { assignmentStatus: 'CANCELLED' },
        });

        await tx.notification.create({
          data: {
            userId: version.policy.ownerId,
            type: 'POLICY_APPROVAL_REJECTED',
            title: 'Policy approval rejected',
            message: `${version.policy.policyCode} (${version.versionLabel}) was rejected during approval and requires revision.`,
            entityType: 'policy_version',
            entityId: versionId,
          },
        });

        await tx.auditLog.create({
          data: {
            actorType: AuditActorType.USER,
            actorId: actor.id,
            actorEmailSnapshot: actor.email,
            action: 'POLICY_APPROVAL_REJECTED',
            entityType: 'policy_version',
            entityId: versionId,
            beforeState: {
              status: PolicyVersionStatus.PENDING_APPROVAL,
              roundNumber: version.reviewRound,
            } as Prisma.InputJsonValue,
            afterState: {
              status: PolicyVersionStatus.REVISION_REQUIRED,
              roundNumber: version.reviewRound,
              approvalId: approval.id,
              decision: body.decision,
            } as Prisma.InputJsonValue,
          },
        });

        return;
      }

      // APPROVED: check if all active approvers in this round have approved
      const activeApprovals = await tx.policyApproval.findMany({
        where: {
          policyVersionId: versionId,
          roundNumber: version.reviewRound,
          assignmentStatus: 'ACTIVE',
        },
        select: { id: true, decision: true },
      });

      const allApproved =
        activeApprovals.length > 0 && activeApprovals.every((a) => a.decision === 'APPROVED');

      let nextStatus: PolicyVersionStatus = PolicyVersionStatus.PENDING_APPROVAL;
      if (allApproved) {
        nextStatus = PolicyVersionStatus.APPROVED;
        await tx.policyVersion.update({
          where: { id: versionId },
          data: { status: PolicyVersionStatus.APPROVED },
        });

        await this.notifyOwnerAndGovernanceAdmins(tx, version.policy.ownerId, {
          type: 'POLICY_VERSION_APPROVED',
          title: 'Policy version approved',
          message: `${version.policy.policyCode} (${version.versionLabel}) is approved and ready for publication.`,
          entityType: 'policy_version',
          entityId: versionId,
        });
      }

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_APPROVAL_APPROVED',
          entityType: 'policy_version',
          entityId: versionId,
          beforeState: {
            status: PolicyVersionStatus.PENDING_APPROVAL,
            roundNumber: version.reviewRound,
          } as Prisma.InputJsonValue,
          afterState: {
            status: nextStatus,
            roundNumber: version.reviewRound,
            approvalId: approval.id,
            decision: body.decision,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findVersionById(versionId);
    if (!updated) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return updated;
  }

  async reassignReviewer(
    versionId: string,
    reviewId: string,
    body: ReassignReviewerBody,
    actor: Actor,
  ) {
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

      const isGovAdmin = actor.permissions.includes('policy:read_all');
      if (!isGovAdmin && version.policy.ownerId !== actor.id) {
        throw new ForbiddenError(
          'Only the policy owner or Governance Admin can reassign reviewers',
          'FORBIDDEN',
        );
      }

      if (version.policy.isArchived) {
        throw new ConflictError('Cannot reassign reviewers on an archived policy', 'POLICY_ARCHIVED');
      }
      if (version.status !== PolicyVersionStatus.IN_REVIEW) {
        throw new ConflictError(
          `Cannot reassign reviewers when version is in ${version.status} status`,
          'INVALID_WORKFLOW_TRANSITION',
        );
      }

      const oldReview = await tx.policyReview.findFirst({
        where: { id: reviewId, policyVersionId: versionId },
        include: { reviewer: { select: { id: true, isActive: true } } },
      });
      if (!oldReview) {
        throw new NotFoundError('Review assignment not found', 'REVIEW_NOT_FOUND');
      }
      if (oldReview.roundNumber !== version.reviewRound) {
        throw new ConflictError('Can only reassign reviews in the active round', 'INVALID_ASSIGNMENT_ROUND');
      }
      if (oldReview.decision !== 'PENDING') {
        throw new ConflictError(
          'Completed review decisions cannot be reassigned',
          'ASSIGNMENT_ALREADY_DECIDED',
        );
      }
      const canReassignCancelled =
        oldReview.assignmentStatus === 'CANCELLED' && !oldReview.reviewer.isActive;
      if (oldReview.assignmentStatus !== 'ACTIVE' && !canReassignCancelled) {
        throw new ConflictError(
          'Only active pending or deactivated-cancelled review assignments can be reassigned',
          'INVALID_ASSIGNMENT_STATUS',
        );
      }

      await this.validateReplacementAssignee(tx, {
        versionId,
        roundNumber: version.reviewRound,
        ownerId: version.policy.ownerId,
        createdBy: version.createdBy,
        candidateId: body.newReviewerId,
        targetRole: 'REVIEWER',
      });

      const now = new Date();
      await tx.policyReview.update({
        where: { id: oldReview.id },
        data: {
          assignmentStatus: 'REASSIGNED',
          reassignedBy: actor.id,
          reassignedAt: now,
          reassignmentReason: body.reason,
        },
      });

      const newReview = await tx.policyReview.create({
        data: {
          policyVersionId: versionId,
          roundNumber: version.reviewRound,
          reviewerId: body.newReviewerId,
          assignmentStatus: 'ACTIVE',
          decision: 'PENDING',
          reassignedFromId: oldReview.id,
        },
      });

      await tx.notification.create({
        data: {
          userId: body.newReviewerId,
          type: 'POLICY_REVIEW_REQUESTED',
          title: 'Policy review reassigned to you',
          message: `You have been assigned to review ${version.policy.policyCode} (${version.versionLabel}).`,
          entityType: 'policy_version',
          entityId: versionId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_REVIEW_REASSIGNED',
          entityType: 'policy_version',
          entityId: versionId,
          beforeState: {
            oldReviewId: oldReview.id,
            oldReviewerId: oldReview.reviewerId,
          } as Prisma.InputJsonValue,
          afterState: {
            newReviewId: newReview.id,
            newReviewerId: body.newReviewerId,
            reason: body.reason,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findVersionById(versionId);
    if (!updated) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return updated;
  }

  async reassignApprover(
    versionId: string,
    approvalId: string,
    body: ReassignApproverBody,
    actor: Actor,
  ) {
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
      if (version.policy.isArchived) {
        throw new ConflictError('Cannot reassign approvers on an archived policy', 'POLICY_ARCHIVED');
      }
      if (
        version.status !== PolicyVersionStatus.IN_REVIEW &&
        version.status !== PolicyVersionStatus.PENDING_APPROVAL
      ) {
        throw new ConflictError(
          `Cannot reassign approvers when version is in ${version.status} status`,
          'INVALID_WORKFLOW_TRANSITION',
        );
      }

      const oldApproval = await tx.policyApproval.findFirst({
        where: { id: approvalId, policyVersionId: versionId },
        include: { approver: { select: { id: true, isActive: true } } },
      });
      if (!oldApproval) {
        throw new NotFoundError('Approval assignment not found', 'APPROVAL_NOT_FOUND');
      }
      if (oldApproval.roundNumber !== version.reviewRound) {
        throw new ConflictError('Can only reassign approvals in the active round', 'INVALID_ASSIGNMENT_ROUND');
      }
      if (oldApproval.decision !== 'PENDING') {
        throw new ConflictError(
          'Completed approval decisions cannot be reassigned',
          'ASSIGNMENT_ALREADY_DECIDED',
        );
      }
      const canReassignCancelled =
        oldApproval.assignmentStatus === 'CANCELLED' && !oldApproval.approver.isActive;
      if (
        oldApproval.assignmentStatus !== 'ACTIVE' &&
        oldApproval.assignmentStatus !== 'QUEUED' &&
        !canReassignCancelled
      ) {
        throw new ConflictError(
          'Only queued, active pending, or deactivated-cancelled approval assignments can be reassigned',
          'INVALID_ASSIGNMENT_STATUS',
        );
      }

      await this.validateReplacementAssignee(tx, {
        versionId,
        roundNumber: version.reviewRound,
        ownerId: version.policy.ownerId,
        createdBy: version.createdBy,
        candidateId: body.newApproverId,
        targetRole: 'APPROVER',
      });

      const now = new Date();
      const newStatus =
        version.status === PolicyVersionStatus.PENDING_APPROVAL ? 'ACTIVE' : 'QUEUED';

      await tx.policyApproval.update({
        where: { id: oldApproval.id },
        data: {
          assignmentStatus: 'REASSIGNED',
          reassignedBy: actor.id,
          reassignedAt: now,
          reassignmentReason: body.reason,
        },
      });

      const newApproval = await tx.policyApproval.create({
        data: {
          policyVersionId: versionId,
          roundNumber: version.reviewRound,
          approverId: body.newApproverId,
          assignmentStatus: newStatus,
          activatedAt: newStatus === 'ACTIVE' ? now : null,
          decision: 'PENDING',
          reassignedFromId: oldApproval.id,
        },
      });

      if (newStatus === 'ACTIVE') {
        await tx.notification.create({
          data: {
            userId: body.newApproverId,
            type: 'POLICY_APPROVAL_REQUESTED',
            title: 'Policy approval reassigned to you',
            message: `${version.policy.policyCode} (${version.versionLabel}) awaits your approval.`,
            entityType: 'policy_version',
            entityId: versionId,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_APPROVAL_REASSIGNED',
          entityType: 'policy_version',
          entityId: versionId,
          beforeState: {
            oldApprovalId: oldApproval.id,
            oldApproverId: oldApproval.approverId,
          } as Prisma.InputJsonValue,
          afterState: {
            newApprovalId: newApproval.id,
            newApproverId: body.newApproverId,
            assignmentStatus: newStatus,
            reason: body.reason,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findVersionById(versionId);
    if (!updated) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return updated;
  }

  private async validateReplacementAssignee(
    tx: Prisma.TransactionClient,
    params: {
      versionId: string;
      roundNumber: number;
      ownerId: string;
      createdBy: string;
      candidateId: string;
      targetRole: 'REVIEWER' | 'APPROVER';
    },
  ): Promise<void> {
    if (params.candidateId === params.ownerId || params.candidateId === params.createdBy) {
      throw new ValidationError(
        'Policy owner or version creator cannot be assigned as a reviewer or approver',
        [{ field: 'candidateId', message: 'Separation of duties violation' }],
        'SEPARATION_OF_DUTIES_VIOLATION',
      );
    }

    const candidate = await tx.user.findUnique({
      where: { id: params.candidateId },
      select: {
        id: true,
        email: true,
        isActive: true,
        userRoles: { select: { role: { select: { name: true } } } },
      },
    });

    if (!candidate || !candidate.isActive) {
      throw new ValidationError(
        'Replacement assignee must be an active user',
        [{ field: 'candidateId', message: 'User is inactive or not found' }],
        'INVALID_ASSIGNEE',
      );
    }

    if (!candidate.userRoles.some((ur) => ur.role.name === params.targetRole)) {
      throw new ValidationError(
        `Replacement user must hold the ${params.targetRole} role`,
        [{ field: 'candidateId', message: `User does not hold ${params.targetRole} role` }],
        'INVALID_ASSIGNEE_ROLE',
      );
    }

    if (params.targetRole === 'REVIEWER') {
      const opposite = await tx.policyApproval.findFirst({
        where: {
          policyVersionId: params.versionId,
          approverId: params.candidateId,
          assignmentStatus: { not: 'CANCELLED' },
        },
        select: { id: true },
      });
      if (opposite) {
        throw new ValidationError(
          'A user assigned to approve this policy version cannot review it',
          [{ field: 'newReviewerId', message: 'Reviewer/approver overlap' }],
          'REVIEWER_APPROVER_OVERLAP',
        );
      }

      const duplicate = await tx.policyReview.findFirst({
        where: {
          policyVersionId: params.versionId,
          roundNumber: params.roundNumber,
          reviewerId: params.candidateId,
          assignmentStatus: 'ACTIVE',
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictError(
          'User is already an active reviewer in this round',
          'DUPLICATE_ASSIGNMENT',
        );
      }
    } else {
      const opposite = await tx.policyReview.findFirst({
        where: {
          policyVersionId: params.versionId,
          reviewerId: params.candidateId,
          assignmentStatus: { not: 'CANCELLED' },
        },
        select: { id: true },
      });
      if (opposite) {
        throw new ValidationError(
          'A user assigned to review this policy version cannot approve it',
          [{ field: 'newApproverId', message: 'Reviewer/approver overlap' }],
          'REVIEWER_APPROVER_OVERLAP',
        );
      }

      const duplicate = await tx.policyApproval.findFirst({
        where: {
          policyVersionId: params.versionId,
          roundNumber: params.roundNumber,
          approverId: params.candidateId,
          assignmentStatus: { in: ['QUEUED', 'ACTIVE'] },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictError(
          'User is already an active or queued approver in this round',
          'DUPLICATE_ASSIGNMENT',
        );
      }
    }
  }

  private async notifyOwnerAndGovernanceAdmins(
    tx: Prisma.TransactionClient,
    ownerId: string,
    payload: { type: string; title: string; message: string; entityType: string; entityId: string },
  ): Promise<void> {
    const admins = await tx.user.findMany({
      where: {
        isActive: true,
        userRoles: { some: { role: { name: 'GOVERNANCE_ADMIN' } } },
      },
      select: { id: true },
    });

    const recipientIds = new Set<string>([ownerId, ...admins.map((a) => a.id)]);
    await tx.notification.createMany({
      data: [...recipientIds].map((userId) => ({
        userId,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        entityType: payload.entityType,
        entityId: payload.entityId,
      })),
    });
  }
}

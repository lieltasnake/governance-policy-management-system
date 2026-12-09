import { AuditActorType, PolicyVersionStatus, Prisma, PrismaClient } from '@prisma/client';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../common/errors/appError';
import type { Actor } from '../users/users.service';
import type {
  CreatePolicyBody,
  CreateVersionBody,
  ListPoliciesQuery,
  SubmitReviewBody,
  UpdatePolicyBody,
  UpdateVersionBody,
} from './dtos/policy.dto';
import {
  PoliciesRepository,
  type PolicySummaryRecord,
  type PolicyVersionDetailRecord,
} from './policies.repository';

const IN_FLIGHT_VERSION_STATUSES = new Set<PolicyVersionStatus>([
  PolicyVersionStatus.DRAFT,
  PolicyVersionStatus.IN_REVIEW,
  PolicyVersionStatus.REVISION_REQUIRED,
  PolicyVersionStatus.PENDING_APPROVAL,
  PolicyVersionStatus.APPROVED,
  PolicyVersionStatus.SCHEDULED_PUBLICATION,
]);

const EDITABLE_VERSION_STATUSES = new Set<PolicyVersionStatus>([
  PolicyVersionStatus.DRAFT,
  PolicyVersionStatus.REVISION_REQUIRED,
]);

export class PoliciesService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly repo: PoliciesRepository,
  ) {}

  private canReadAll(actor: Actor): boolean {
    return actor.permissions.includes('policy:read_all');
  }

  async list(query: ListPoliciesQuery, actor: Actor) {
    const canReadAll = this.canReadAll(actor);
    const actorUser = canReadAll ? null : await this.repo.findUserAccessContext(actor.id);

    const { items, total } = await this.repo.list(query, {
      canReadAll,
      actorId: actor.id,
      actorDepartmentId: actorUser?.departmentId ?? null,
    });

    const scopedItems = canReadAll
      ? items
      : items.map((p) => this.filterPolicyVersionsForActor(p, actor.id));

    return {
      items: scopedItems,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async getById(id: string, actor: Actor) {
    const policy = await this.repo.findById(id);
    if (!policy) {
      throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    }

    if (this.canReadAll(actor)) {
      return policy;
    }

    const versions = await this.repo.listVersionsByPolicyId(id);
    const hasPrivilegedAccess = await this.hasPolicyPrivilegedReadAccess(policy, versions, actor.id);
    if (!hasPrivilegedAccess) {
      const published = versions.find((v) => v.status === PolicyVersionStatus.PUBLISHED);
      if (!published || policy.isArchived) {
        throw new ForbiddenError('You do not have access to this policy', 'POLICY_ACCESS_DENIED');
      }
      const allowed = await this.canEmployeeViewRestrictedPolicy(policy, published.id, actor.id);
      if (!allowed) {
        throw new ForbiddenError('You do not have access to this policy', 'POLICY_ACCESS_DENIED');
      }
      return this.filterPolicyVersionsForActor(policy, actor.id);
    }

    return policy;
  }

  async create(body: CreatePolicyBody, actor: Actor) {
    const existingCode = await this.repo.findByPolicyCode(body.policyCode);
    if (existingCode) {
      throw new ConflictError('Policy code already exists', 'POLICY_CODE_CONFLICT');
    }

    const category = await this.repo.findCategoryById(body.categoryId);
    if (!category) {
      throw new ValidationError(
        'Policy category not found',
        [{ field: 'categoryId', message: 'Category not found' }],
        'INVALID_CATEGORY',
      );
    }
    if (!category.isActive) {
      throw new ConflictError('Policy category is inactive', 'INACTIVE_CATEGORY');
    }

    const department = await this.repo.findDepartmentById(body.owningDepartmentId);
    if (!department) {
      throw new ValidationError(
        'Owning department not found',
        [{ field: 'owningDepartmentId', message: 'Department not found' }],
        'INVALID_DEPARTMENT',
      );
    }
    if (!department.isActive) {
      throw new ConflictError('Owning department is inactive', 'INACTIVE_DEPARTMENT');
    }

    const ownerId = body.ownerId ?? actor.id;
    if (ownerId !== actor.id && !this.canReadAll(actor)) {
      throw new ForbiddenError(
        'Only Governance Admin can assign a different policy owner',
        'OWNER_ASSIGNMENT_FORBIDDEN',
      );
    }

    const ownerUser = await this.repo.findUserAccessContext(ownerId);
    if (!ownerUser || !ownerUser.isActive) {
      throw new ValidationError(
        'Policy owner must be an active user',
        [{ field: 'ownerId', message: 'Active owner user not found' }],
        'INVALID_OWNER',
      );
    }

    const createdPolicy = await this.prisma.$transaction(async (tx) => {
      const policy = await tx.policy.create({
        data: {
          policyCode: body.policyCode,
          title: body.title,
          categoryId: body.categoryId,
          owningDepartmentId: body.owningDepartmentId,
          ownerId,
          visibility: body.visibility,
          reviewFrequencyMonths: body.reviewFrequencyMonths,
        },
      });

      const version = await tx.policyVersion.create({
        data: {
          policyId: policy.id,
          versionNumber: 1,
          versionLabel: '1.0',
          title: body.title,
          summary: body.summary,
          content: body.content,
          status: PolicyVersionStatus.DRAFT,
          reviewRound: 0,
          requiresAcknowledgment: true,
          acknowledgmentDueDays: body.acknowledgmentDueDays,
          changeNotes: body.changeNotes ?? null,
          createdBy: actor.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_CREATED',
          entityType: 'policy',
          entityId: policy.id,
          afterState: {
            policyCode: policy.policyCode,
            title: policy.title,
            categoryId: policy.categoryId,
            owningDepartmentId: policy.owningDepartmentId,
            ownerId: policy.ownerId,
            visibility: policy.visibility,
            initialVersionId: version.id,
            versionNumber: 1,
          } as Prisma.InputJsonValue,
        },
      });

      return policy;
    });

    const full = await this.repo.findById(createdPolicy.id);
    if (!full) throw new NotFoundError('Policy not found after create', 'POLICY_NOT_FOUND');
    return full;
  }

  async update(id: string, body: UpdatePolicyBody, actor: Actor) {
    const existing = await this.repo.findById(id);
    if (!existing) {
      throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    }

    const isGovAdmin = this.canReadAll(actor);
    if (!isGovAdmin && existing.ownerId !== actor.id) {
      throw new ForbiddenError('Only the policy owner or Governance Admin can update this policy', 'FORBIDDEN');
    }
    if (existing.isArchived) {
      throw new ConflictError('Archived policies cannot be modified', 'POLICY_ARCHIVED');
    }

    if (body.ownerId !== undefined && body.ownerId !== existing.ownerId && !isGovAdmin) {
      throw new ForbiddenError(
        'Only Governance Admin can reassign policy ownership',
        'OWNER_REASSIGNMENT_FORBIDDEN',
      );
    }

    if (body.categoryId !== undefined) {
      const category = await this.repo.findCategoryById(body.categoryId);
      if (!category) {
        throw new ValidationError(
          'Policy category not found',
          [{ field: 'categoryId', message: 'Category not found' }],
          'INVALID_CATEGORY',
        );
      }
      if (!category.isActive) {
        throw new ConflictError('Policy category is inactive', 'INACTIVE_CATEGORY');
      }
    }

    if (body.owningDepartmentId !== undefined) {
      const department = await this.repo.findDepartmentById(body.owningDepartmentId);
      if (!department) {
        throw new ValidationError(
          'Owning department not found',
          [{ field: 'owningDepartmentId', message: 'Department not found' }],
          'INVALID_DEPARTMENT',
        );
      }
      if (!department.isActive) {
        throw new ConflictError('Owning department is inactive', 'INACTIVE_DEPARTMENT');
      }
    }

    if (body.ownerId !== undefined) {
      const nextOwner = await this.repo.findUserAccessContext(body.ownerId);
      if (!nextOwner || !nextOwner.isActive) {
        throw new ValidationError(
          'Policy owner must be an active user',
          [{ field: 'ownerId', message: 'Active owner user not found' }],
          'INVALID_OWNER',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.policy.update({
        where: { id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
          ...(body.owningDepartmentId !== undefined
            ? { owningDepartmentId: body.owningDepartmentId }
            : {}),
          ...(body.ownerId !== undefined ? { ownerId: body.ownerId } : {}),
          ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
          ...(body.reviewFrequencyMonths !== undefined
            ? { reviewFrequencyMonths: body.reviewFrequencyMonths }
            : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_UPDATED',
          entityType: 'policy',
          entityId: id,
          beforeState: {
            title: existing.title,
            categoryId: existing.categoryId,
            owningDepartmentId: existing.owningDepartmentId,
            ownerId: existing.ownerId,
            visibility: existing.visibility,
            reviewFrequencyMonths: existing.reviewFrequencyMonths,
          } as Prisma.InputJsonValue,
          afterState: {
            title: body.title ?? existing.title,
            categoryId: body.categoryId ?? existing.categoryId,
            owningDepartmentId: body.owningDepartmentId ?? existing.owningDepartmentId,
            ownerId: body.ownerId ?? existing.ownerId,
            visibility: body.visibility ?? existing.visibility,
            reviewFrequencyMonths: body.reviewFrequencyMonths ?? existing.reviewFrequencyMonths,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findById(id);
    if (!updated) throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    return updated;
  }

  async listVersions(policyId: string, actor: Actor) {
    const policy = await this.repo.findById(policyId);
    if (!policy) {
      throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    }

    const versions = await this.repo.listVersionsByPolicyId(policyId);
    if (this.canReadAll(actor)) {
      return versions;
    }

    const hasPrivilegedAccess = await this.hasPolicyPrivilegedReadAccess(policy, versions, actor.id);
    if (hasPrivilegedAccess) {
      return versions;
    }

    const published = versions.filter((v) => v.status === PolicyVersionStatus.PUBLISHED);
    if (published.length === 0 || policy.isArchived) {
      throw new ForbiddenError('You do not have access to this policy', 'POLICY_ACCESS_DENIED');
    }

    const allowed = await this.canEmployeeViewRestrictedPolicy(policy, published[0]!.id, actor.id);
    if (!allowed) {
      throw new ForbiddenError('You do not have access to this policy', 'POLICY_ACCESS_DENIED');
    }
    return published;
  }

  async createVersion(policyId: string, body: CreateVersionBody, actor: Actor) {
    const policy = await this.repo.findById(policyId);
    if (!policy) {
      throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    }

    if (!this.canReadAll(actor) && policy.ownerId !== actor.id) {
      throw new ForbiddenError(
        'Only the policy owner or Governance Admin can create a new version',
        'FORBIDDEN',
      );
    }

    if (policy.isArchived) {
      throw new ConflictError('Cannot create a version for an archived policy', 'POLICY_ARCHIVED');
    }

    const createdVersionId = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM policies WHERE id = ${policyId}::uuid FOR UPDATE`;

      const existingVersions = await tx.policyVersion.findMany({
        where: { policyId },
        orderBy: [{ versionNumber: 'desc' }],
      });

      const inFlight = existingVersions.find((v) => IN_FLIGHT_VERSION_STATUSES.has(v.status));
      if (inFlight) {
        throw new ConflictError(
          `Cannot create a new draft while version ${inFlight.versionLabel} is in ${inFlight.status} status`,
          'IN_FLIGHT_VERSION_EXISTS',
        );
      }

      const latest = existingVersions[0];
      const nextNumber = (latest?.versionNumber ?? 0) + 1;
      const versionLabel = `${nextNumber}.0`;

      const title = body.title ?? latest?.title ?? policy.title;
      const summary = body.summary ?? latest?.summary ?? '';
      const content = body.content ?? latest?.content ?? '';

      if (!summary.trim() || !content.trim()) {
        throw new ValidationError(
          'Summary and content are required',
          [{ field: 'content', message: 'Summary and content cannot be empty' }],
          'VALIDATION_ERROR',
        );
      }

      const version = await tx.policyVersion.create({
        data: {
          policyId,
          versionNumber: nextNumber,
          versionLabel,
          title,
          summary,
          content,
          status: PolicyVersionStatus.DRAFT,
          reviewRound: 0,
          requiresAcknowledgment: true,
          acknowledgmentDueDays: body.acknowledgmentDueDays ?? latest?.acknowledgmentDueDays ?? 30,
          changeNotes: body.changeNotes ?? null,
          createdBy: actor.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_VERSION_CREATED',
          entityType: 'policy_version',
          entityId: version.id,
          afterState: {
            policyId,
            versionNumber: nextNumber,
            versionLabel,
            status: PolicyVersionStatus.DRAFT,
          } as Prisma.InputJsonValue,
        },
      });

      return version.id;
    });

    const full = await this.repo.findVersionById(createdVersionId);
    if (!full) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return full;
  }

  async getVersionById(versionId: string, actor: Actor) {
    const version = await this.repo.findVersionById(versionId);
    if (!version) {
      throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    }

    if (this.canReadAll(actor)) {
      return version;
    }

    const isOwner = version.policy.ownerId === actor.id;
    const isReviewer = version.reviews.some(
      (r) => r.reviewerId === actor.id && r.assignmentStatus !== 'CANCELLED',
    );
    const isApprover = version.approvals.some(
      (a) =>
        a.approverId === actor.id &&
        (a.assignmentStatus === 'ACTIVE' || a.assignmentStatus === 'REASSIGNED'),
    );

    if (isOwner || isReviewer || isApprover) {
      return version;
    }

    if (version.status !== PolicyVersionStatus.PUBLISHED || version.policy.isArchived) {
      throw new ForbiddenError('You do not have access to this policy version', 'POLICY_ACCESS_DENIED');
    }

    const allowed = await this.canEmployeeViewRestrictedPolicy(
      version.policy,
      version.id,
      actor.id,
    );
    if (!allowed) {
      throw new ForbiddenError('You do not have access to this policy version', 'POLICY_ACCESS_DENIED');
    }

    return version;
  }

  async updateVersion(versionId: string, body: UpdateVersionBody, actor: Actor) {
    const existing = await this.repo.findVersionById(versionId);
    if (!existing) {
      throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    }

    if (!this.canReadAll(actor) && existing.policy.ownerId !== actor.id) {
      throw new ForbiddenError(
        'Only the policy owner or Governance Admin can edit this version',
        'FORBIDDEN',
      );
    }

    if (existing.policy.isArchived) {
      throw new ConflictError('Archived policies cannot be modified', 'POLICY_ARCHIVED');
    }

    if (!EDITABLE_VERSION_STATUSES.has(existing.status)) {
      throw new ConflictError(
        `Policy version in ${existing.status} status is immutable and cannot be edited`,
        'VERSION_IMMUTABLE',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM policy_versions WHERE id = ${versionId}::uuid FOR UPDATE`;

      const locked = await tx.policyVersion.findUnique({
        where: { id: versionId },
        select: { status: true },
      });
      if (!locked || !EDITABLE_VERSION_STATUSES.has(locked.status)) {
        throw new ConflictError(
          'Policy version is no longer editable',
          'VERSION_IMMUTABLE',
        );
      }

      await tx.policyVersion.update({
        where: { id: versionId },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.summary !== undefined ? { summary: body.summary } : {}),
          ...(body.content !== undefined ? { content: body.content } : {}),
          ...(body.acknowledgmentDueDays !== undefined
            ? { acknowledgmentDueDays: body.acknowledgmentDueDays }
            : {}),
          ...(body.changeNotes !== undefined ? { changeNotes: body.changeNotes } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_VERSION_UPDATED',
          entityType: 'policy_version',
          entityId: versionId,
          beforeState: {
            title: existing.title,
            summary: existing.summary,
            acknowledgmentDueDays: existing.acknowledgmentDueDays,
          } as Prisma.InputJsonValue,
          afterState: {
            title: body.title ?? existing.title,
            summary: body.summary ?? existing.summary,
            acknowledgmentDueDays: body.acknowledgmentDueDays ?? existing.acknowledgmentDueDays,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findVersionById(versionId);
    if (!updated) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return updated;
  }

  async submitForReview(versionId: string, body: SubmitReviewBody, actor: Actor) {
    const existing = await this.repo.findVersionById(versionId);
    if (!existing) {
      throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    }

    if (!this.canReadAll(actor) && existing.policy.ownerId !== actor.id) {
      throw new ForbiddenError(
        'Only the policy owner or Governance Admin can submit this version for review',
        'FORBIDDEN',
      );
    }

    if (existing.policy.isArchived) {
      throw new ConflictError('Cannot submit an archived policy for review', 'POLICY_ARCHIVED');
    }

    const reviewerIds = [...new Set(body.reviewerIds)];
    const approverIds = [...new Set(body.approverIds)];

    // Disjointness between reviewers and approvers
    const approverSet = new Set(approverIds);
    const overlap = reviewerIds.filter((id) => approverSet.has(id));
    if (overlap.length > 0) {
      throw new ValidationError(
        'The same user cannot be both a reviewer and an approver for the same policy version',
        [{ field: 'approverIds', message: 'Reviewer and approver sets must be disjoint' }],
        'REVIEWER_APPROVER_OVERLAP',
      );
    }

    // Separation of Duties: owner and creator cannot review or approve
    const forbiddenAssignees = new Set([existing.policy.ownerId, existing.createdBy]);
    for (const id of [...reviewerIds, ...approverIds]) {
      if (forbiddenAssignees.has(id)) {
        throw new ValidationError(
          'Policy owner or version creator cannot be assigned as a reviewer or approver',
          [{ field: 'reviewerIds', message: 'Separation of duties violation' }],
          'SEPARATION_OF_DUTIES_VIOLATION',
        );
      }
    }

    // Cross-round disjointness on the same policy version
    const priorReviewers = new Set(
      existing.reviews
        .filter((r) => r.assignmentStatus !== 'CANCELLED')
        .map((r) => r.reviewerId),
    );
    const priorApprovers = new Set(
      existing.approvals
        .filter((a) => a.assignmentStatus !== 'CANCELLED')
        .map((a) => a.approverId),
    );

    if (reviewerIds.some((id) => priorApprovers.has(id))) {
      throw new ValidationError(
        'A user who was assigned to approve this policy version cannot review it',
        [{ field: 'reviewerIds', message: 'Cross-round reviewer/approver overlap' }],
        'REVIEWER_APPROVER_OVERLAP',
      );
    }
    if (approverIds.some((id) => priorReviewers.has(id))) {
      throw new ValidationError(
        'A user who reviewed this policy version cannot approve it',
        [{ field: 'approverIds', message: 'Cross-round reviewer/approver overlap' }],
        'REVIEWER_APPROVER_OVERLAP',
      );
    }

    // Validate all assignees are active and hold the required role
    const allUsers = await this.repo.findUsersWithRolesByIds([...reviewerIds, ...approverIds]);
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    for (const id of reviewerIds) {
      const u = userMap.get(id);
      if (!u || !u.isActive) {
        throw new ValidationError(
          'All assigned reviewers must be active users',
          [{ field: 'reviewerIds', message: `Reviewer ${id} is inactive or not found` }],
          'INVALID_REVIEWER',
        );
      }
      if (!u.userRoles.some((ur) => ur.role.name === 'REVIEWER')) {
        throw new ValidationError(
          'All assigned reviewers must hold the REVIEWER role',
          [{ field: 'reviewerIds', message: `User ${u.email} does not hold REVIEWER role` }],
          'INVALID_REVIEWER_ROLE',
        );
      }
    }

    for (const id of approverIds) {
      const u = userMap.get(id);
      if (!u || !u.isActive) {
        throw new ValidationError(
          'All assigned approvers must be active users',
          [{ field: 'approverIds', message: `Approver ${id} is inactive or not found` }],
          'INVALID_APPROVER',
        );
      }
      if (!u.userRoles.some((ur) => ur.role.name === 'APPROVER')) {
        throw new ValidationError(
          'All assigned approvers must hold the APPROVER role',
          [{ field: 'approverIds', message: `User ${u.email} does not hold APPROVER role` }],
          'INVALID_APPROVER_ROLE',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM policy_versions WHERE id = ${versionId}::uuid FOR UPDATE`;

      const locked = await tx.policyVersion.findUnique({
        where: { id: versionId },
        include: { documents: { select: { id: true } } },
      });
      if (!locked) {
        throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
      }
      if (!EDITABLE_VERSION_STATUSES.has(locked.status)) {
        throw new ConflictError(
          `Cannot submit version for review from ${locked.status} status`,
          'INVALID_WORKFLOW_TRANSITION',
        );
      }
      if (!locked.title.trim() || (!locked.content.trim() && locked.documents.length === 0)) {
        throw new ValidationError(
          'Policy version must have title and content or an attached document before review',
          [{ field: 'content', message: 'Content or document is required' }],
          'INCOMPLETE_POLICY_VERSION',
        );
      }

      const nextRound = locked.reviewRound + 1;

      await tx.policyVersion.update({
        where: { id: versionId },
        data: {
          status: PolicyVersionStatus.IN_REVIEW,
          reviewRound: nextRound,
        },
      });

      await tx.policyReview.createMany({
        data: reviewerIds.map((reviewerId) => ({
          policyVersionId: versionId,
          roundNumber: nextRound,
          reviewerId,
          assignmentStatus: 'ACTIVE',
          decision: 'PENDING',
        })),
      });

      await tx.policyApproval.createMany({
        data: approverIds.map((approverId) => ({
          policyVersionId: versionId,
          roundNumber: nextRound,
          approverId,
          assignmentStatus: 'QUEUED',
          decision: 'PENDING',
        })),
      });

      await tx.notification.createMany({
        data: reviewerIds.map((reviewerId) => ({
          userId: reviewerId,
          type: 'POLICY_REVIEW_REQUESTED',
          title: 'Policy review requested',
          message: `You have been assigned to review ${existing.policy.policyCode} (${existing.versionLabel}).`,
          entityType: 'policy_version',
          entityId: versionId,
        })),
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'POLICY_VERSION_SUBMITTED_FOR_REVIEW',
          entityType: 'policy_version',
          entityId: versionId,
          beforeState: {
            status: locked.status,
            reviewRound: locked.reviewRound,
          } as Prisma.InputJsonValue,
          afterState: {
            status: PolicyVersionStatus.IN_REVIEW,
            reviewRound: nextRound,
            reviewerIds,
            approverIds,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const updated = await this.repo.findVersionById(versionId);
    if (!updated) throw new NotFoundError('Policy version not found', 'POLICY_VERSION_NOT_FOUND');
    return updated;
  }

  private filterPolicyVersionsForActor(
    policy: PolicySummaryRecord,
    actorId: string,
  ): PolicySummaryRecord {
    if (policy.ownerId === actorId) {
      return policy;
    }
    return {
      ...policy,
      versions: policy.versions.filter((v) => v.status === PolicyVersionStatus.PUBLISHED),
    };
  }

  private async hasPolicyPrivilegedReadAccess(
    policy: PolicySummaryRecord,
    versions: PolicyVersionDetailRecord[],
    actorId: string,
  ): Promise<boolean> {
    if (policy.ownerId === actorId) return true;
    return versions.some(
      (v) =>
        v.reviews.some((r) => r.reviewerId === actorId && r.assignmentStatus !== 'CANCELLED') ||
        v.approvals.some(
          (a) =>
            a.approverId === actorId &&
            (a.assignmentStatus === 'ACTIVE' || a.assignmentStatus === 'REASSIGNED'),
        ),
    );
  }

  private async canEmployeeViewRestrictedPolicy(
    policy: { visibility: string; owningDepartmentId: string },
    publishedVersionId: string,
    actorId: string,
  ): Promise<boolean> {
    if (policy.visibility === 'PUBLIC_INTERNAL') {
      return true;
    }
    const actorUser = await this.repo.findUserAccessContext(actorId);
    if (actorUser?.departmentId && actorUser.departmentId === policy.owningDepartmentId) {
      return true;
    }
    return this.repo.isUserAudienceMember(publishedVersionId, actorId);
  }
}

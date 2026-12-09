import { Prisma, PrismaClient } from '@prisma/client';
import type { ListPoliciesQuery } from './dtos/policy.dto';

export interface PolicyReadScope {
  canReadAll: boolean;
  actorId: string;
  actorDepartmentId: string | null;
}

const policySummarySelect = {
  id: true,
  policyCode: true,
  title: true,
  categoryId: true,
  owningDepartmentId: true,
  ownerId: true,
  visibility: true,
  reviewFrequencyMonths: true,
  nextReviewDate: true,
  isArchived: true,
  archivedAt: true,
  archivedBy: true,
  archiveReason: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true, code: true } },
  owningDepartment: { select: { id: true, name: true, code: true } },
  owner: { select: { id: true, fullName: true, email: true, employeeCode: true } },
  versions: {
    select: {
      id: true,
      versionNumber: true,
      versionLabel: true,
      title: true,
      status: true,
      effectiveDate: true,
      publishedAt: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: [{ versionNumber: 'desc' as const }],
  },
} satisfies Prisma.PolicySelect;

const policyVersionDetailSelect = {
  id: true,
  policyId: true,
  versionNumber: true,
  versionLabel: true,
  title: true,
  summary: true,
  content: true,
  status: true,
  reviewRound: true,
  requiresAcknowledgment: true,
  acknowledgmentWaiverReason: true,
  acknowledgmentWaivedBy: true,
  acknowledgmentWaivedAt: true,
  acknowledgmentDueDays: true,
  effectiveDate: true,
  expiryDate: true,
  changeNotes: true,
  createdBy: true,
  scheduledBy: true,
  scheduledAt: true,
  publishedBy: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  policy: {
    select: {
      id: true,
      policyCode: true,
      title: true,
      ownerId: true,
      owningDepartmentId: true,
      visibility: true,
      isArchived: true,
      category: { select: { id: true, name: true, code: true } },
      owningDepartment: { select: { id: true, name: true, code: true } },
      owner: { select: { id: true, fullName: true, email: true, employeeCode: true } },
    },
  },
  reviews: {
    select: {
      id: true,
      roundNumber: true,
      reviewerId: true,
      assignmentStatus: true,
      decision: true,
      comments: true,
      reviewedAt: true,
      createdAt: true,
      reviewer: { select: { id: true, fullName: true, email: true } },
    },
    orderBy: [{ roundNumber: 'desc' as const }, { createdAt: 'asc' as const }],
  },
  approvals: {
    select: {
      id: true,
      roundNumber: true,
      approverId: true,
      assignmentStatus: true,
      decision: true,
      comments: true,
      activatedAt: true,
      decidedAt: true,
      createdAt: true,
      approver: { select: { id: true, fullName: true, email: true } },
    },
    orderBy: [{ roundNumber: 'desc' as const }, { createdAt: 'asc' as const }],
  },
  documents: {
    select: {
      id: true,
      displayOrder: true,
      attachedAt: true,
      document: {
        select: {
          id: true,
          originalFilename: true,
          mimeType: true,
          sizeBytes: true,
          createdAt: true,
        },
      },
    },
    orderBy: [{ displayOrder: 'asc' as const }],
  },
} satisfies Prisma.PolicyVersionSelect;

export type PolicySummaryRecord = Prisma.PolicyGetPayload<{ select: typeof policySummarySelect }>;
export type PolicyVersionDetailRecord = Prisma.PolicyVersionGetPayload<{
  select: typeof policyVersionDetailSelect;
}>;

export class PoliciesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(
    query: ListPoliciesQuery,
    scope: PolicyReadScope,
  ): Promise<{ items: PolicySummaryRecord[]; total: number }> {
    const andClauses: Prisma.PolicyWhereInput[] = [];

    if (query.q) {
      andClauses.push({
        OR: [
          { policyCode: { contains: query.q, mode: 'insensitive' } },
          { title: { contains: query.q, mode: 'insensitive' } },
        ],
      });
    }
    if (query.categoryId) andClauses.push({ categoryId: query.categoryId });
    if (query.owningDepartmentId) andClauses.push({ owningDepartmentId: query.owningDepartmentId });
    if (query.ownerId) andClauses.push({ ownerId: query.ownerId });
    if (query.visibility) andClauses.push({ visibility: query.visibility });
    if (query.isArchived !== undefined) andClauses.push({ isArchived: query.isArchived });
    if (query.status) {
      andClauses.push({ versions: { some: { status: query.status } } });
    }

    if (!scope.canReadAll) {
      const publishedVisibilityOr: Prisma.PolicyWhereInput[] = [
        { visibility: 'PUBLIC_INTERNAL' },
        {
          versions: {
            some: {
              status: 'PUBLISHED',
              audienceMembers: { some: { userId: scope.actorId } },
            },
          },
        },
      ];
      if (scope.actorDepartmentId) {
        publishedVisibilityOr.push({ owningDepartmentId: scope.actorDepartmentId });
      }

      andClauses.push({
        OR: [
          { ownerId: scope.actorId },
          {
            versions: {
              some: {
                reviews: {
                  some: { reviewerId: scope.actorId, assignmentStatus: { not: 'CANCELLED' } },
                },
              },
            },
          },
          {
            versions: {
              some: {
                approvals: {
                  some: {
                    approverId: scope.actorId,
                    assignmentStatus: { in: ['ACTIVE', 'REASSIGNED'] },
                  },
                },
              },
            },
          },
          {
            isArchived: false,
            versions: { some: { status: 'PUBLISHED' } },
            OR: publishedVisibilityOr,
          },
        ],
      });
    }

    const where: Prisma.PolicyWhereInput = andClauses.length > 0 ? { AND: andClauses } : {};

    const [total, items] = await this.prisma.$transaction([
      this.prisma.policy.count({ where }),
      this.prisma.policy.findMany({
        where,
        select: policySummarySelect,
        orderBy: [{ updatedAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    return { items, total };
  }

  async findById(id: string): Promise<PolicySummaryRecord | null> {
    return this.prisma.policy.findUnique({
      where: { id },
      select: policySummarySelect,
    });
  }

  async findByPolicyCode(policyCode: string) {
    return this.prisma.policy.findUnique({
      where: { policyCode },
      select: { id: true },
    });
  }

  async listVersionsByPolicyId(policyId: string): Promise<PolicyVersionDetailRecord[]> {
    return this.prisma.policyVersion.findMany({
      where: { policyId },
      select: policyVersionDetailSelect,
      orderBy: [{ versionNumber: 'desc' }],
    });
  }

  async findVersionById(versionId: string): Promise<PolicyVersionDetailRecord | null> {
    return this.prisma.policyVersion.findUnique({
      where: { id: versionId },
      select: policyVersionDetailSelect,
    });
  }

  async findUserAccessContext(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, departmentId: true, isActive: true },
    });
  }

  async findCategoryById(id: string) {
    return this.prisma.policyCategory.findUnique({
      where: { id },
      select: { id: true, isActive: true },
    });
  }

  async findDepartmentById(id: string) {
    return this.prisma.department.findUnique({
      where: { id },
      select: { id: true, isActive: true },
    });
  }

  async findUsersWithRolesByIds(ids: string[]) {
    return this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        email: true,
        fullName: true,
        isActive: true,
        userRoles: { select: { role: { select: { name: true } } } },
      },
    });
  }

  async isUserAudienceMember(policyVersionId: string, userId: string): Promise<boolean> {
    const member = await this.prisma.policyAudienceMember.findUnique({
      where: { policyVersionId_userId: { policyVersionId, userId } },
      select: { id: true },
    });
    return Boolean(member);
  }
}

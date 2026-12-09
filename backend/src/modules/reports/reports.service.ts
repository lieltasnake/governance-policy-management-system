import { PolicyVersionStatus, PrismaClient } from '@prisma/client';
import { getOrgTodayDate } from '../policies/publication.service';

const IN_FLIGHT_STATUSES: PolicyVersionStatus[] = [
  PolicyVersionStatus.DRAFT,
  PolicyVersionStatus.IN_REVIEW,
  PolicyVersionStatus.REVISION_REQUIRED,
  PolicyVersionStatus.PENDING_APPROVAL,
  PolicyVersionStatus.APPROVED,
  PolicyVersionStatus.SCHEDULED_PUBLICATION,
];

export class ReportsService {
  constructor(private readonly prisma: PrismaClient) {}

  async getComplianceReport() {
    const today = getOrgTodayDate();

    const [
      totalPolicies,
      archivedPolicies,
      publishedVersions,
      scheduledPublicationsCount,
      pendingApprovalsCount,
      overdueCandidates,
    ] = await Promise.all([
      this.prisma.policy.count(),
      this.prisma.policy.count({ where: { isArchived: true } }),
      this.prisma.policyVersion.findMany({
        where: {
          status: PolicyVersionStatus.PUBLISHED,
          policy: { isArchived: false },
        },
        select: {
          id: true,
          versionLabel: true,
          effectiveDate: true,
          requiresAcknowledgment: true,
          acknowledgmentWaiverReason: true,
          acknowledgmentWaivedBy: true,
          acknowledgmentWaivedAt: true,
          policy: {
            select: {
              id: true,
              policyCode: true,
              title: true,
              owningDepartment: { select: { id: true, name: true, code: true } },
            },
          },
          _count: {
            select: {
              audienceMembers: true,
            },
          },
        },
        orderBy: [{ publishedAt: 'desc' }],
      }),
      this.prisma.policyVersion.count({
        where: {
          status: PolicyVersionStatus.SCHEDULED_PUBLICATION,
          policy: { isArchived: false },
        },
      }),
      this.prisma.policyVersion.count({
        where: {
          status: PolicyVersionStatus.PENDING_APPROVAL,
          policy: { isArchived: false },
        },
      }),
      this.prisma.policy.findMany({
        where: {
          isArchived: false,
          nextReviewDate: { lte: today },
          versions: {
            some: { status: PolicyVersionStatus.PUBLISHED },
            none: { status: { in: IN_FLIGHT_STATUSES } },
          },
        },
        select: {
          id: true,
          policyCode: true,
          title: true,
          nextReviewDate: true,
          owner: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: [{ nextReviewDate: 'asc' }],
      }),
    ]);

    const requiredVersions = publishedVersions.filter((v) => v.requiresAcknowledgment);
    const waivedVersions = publishedVersions.filter((v) => !v.requiresAcknowledgment);

    const ackCounts =
      requiredVersions.length > 0
        ? await this.prisma.policyAcknowledgment.groupBy({
            by: ['policyVersionId'],
            where: {
              policyVersionId: { in: requiredVersions.map((v) => v.id) },
            },
            _count: { _all: true },
          })
        : [];

    const ackMap = new Map(ackCounts.map((row) => [row.policyVersionId, row._count._all]));

    let totalTargetedAll = 0;
    let totalAcknowledgedAll = 0;

    const policyCompliance = requiredVersions.map((v) => {
      const totalTargeted = v._count.audienceMembers;
      const acknowledgedCount = ackMap.get(v.id) ?? 0;
      const pendingCount = Math.max(0, totalTargeted - acknowledgedCount);
      const acknowledgmentRate =
        totalTargeted > 0 ? Math.round((acknowledgedCount / totalTargeted) * 10000) / 100 : 100;

      totalTargetedAll += totalTargeted;
      totalAcknowledgedAll += acknowledgedCount;

      return {
        policyId: v.policy.id,
        policyCode: v.policy.policyCode,
        title: v.policy.title,
        owningDepartment: v.policy.owningDepartment,
        versionId: v.id,
        versionLabel: v.versionLabel,
        effectiveDate: v.effectiveDate,
        totalTargeted,
        acknowledgedCount,
        pendingCount,
        acknowledgmentRate,
      };
    });

    const overallAcknowledgmentRate =
      totalTargetedAll > 0
        ? Math.round((totalAcknowledgedAll / totalTargetedAll) * 10000) / 100
        : 100;

    return {
      summary: {
        totalPolicies,
        activePolicies: totalPolicies - archivedPolicies,
        archivedPolicies,
        publishedVersionsCount: publishedVersions.length,
        scheduledPublicationsCount,
        pendingApprovalsCount,
        overdueReviewsCount: overdueCandidates.length,
        overallAcknowledgmentRate,
      },
      policyCompliance,
      waivedVersions: waivedVersions.map((v) => ({
        policyId: v.policy.id,
        policyCode: v.policy.policyCode,
        title: v.policy.title,
        versionId: v.id,
        versionLabel: v.versionLabel,
        effectiveDate: v.effectiveDate,
        waiverReason: v.acknowledgmentWaiverReason,
        waivedBy: v.acknowledgmentWaivedBy,
        waivedAt: v.acknowledgmentWaivedAt,
      })),
      overdueReviews: overdueCandidates,
    };
  }
}

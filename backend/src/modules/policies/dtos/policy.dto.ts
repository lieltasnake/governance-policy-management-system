import { PolicyVersionStatus, PolicyVisibility } from '@prisma/client';
import { z } from 'zod';

const uuid = z.string().uuid();

export const listPoliciesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().min(1).max(100).optional(),
    categoryId: uuid.optional(),
    owningDepartmentId: uuid.optional(),
    ownerId: uuid.optional(),
    visibility: z.nativeEnum(PolicyVisibility).optional(),
    status: z.nativeEnum(PolicyVersionStatus).optional(),
    isArchived: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();

export const policyIdParamsSchema = z
  .object({
    id: uuid,
  })
  .strict();

export const policyVersionIdParamsSchema = z
  .object({
    versionId: uuid,
  })
  .strict();

export const createPolicyBodySchema = z
  .object({
    policyCode: z.string().trim().min(1).max(64),
    title: z.string().trim().min(1).max(255),
    categoryId: uuid,
    owningDepartmentId: uuid,
    ownerId: uuid.optional(),
    visibility: z.nativeEnum(PolicyVisibility).default(PolicyVisibility.PUBLIC_INTERNAL),
    reviewFrequencyMonths: z.coerce.number().int().min(1).max(120).default(12),
    summary: z.string().trim().min(1).max(5000),
    content: z.string().trim().min(1).max(200000),
    acknowledgmentDueDays: z.coerce.number().int().min(1).max(365).default(30),
    changeNotes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const updatePolicyBodySchema = z
  .object({
    title: z.string().trim().min(1).max(255).optional(),
    categoryId: uuid.optional(),
    owningDepartmentId: uuid.optional(),
    ownerId: uuid.optional(),
    visibility: z.nativeEnum(PolicyVisibility).optional(),
    reviewFrequencyMonths: z.coerce.number().int().min(1).max(120).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field must be provided',
  });

export const createVersionBodySchema = z
  .object({
    title: z.string().trim().min(1).max(255).optional(),
    summary: z.string().trim().min(1).max(5000).optional(),
    content: z.string().trim().min(1).max(200000).optional(),
    acknowledgmentDueDays: z.coerce.number().int().min(1).max(365).optional(),
    changeNotes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const updateVersionBodySchema = z
  .object({
    title: z.string().trim().min(1).max(255).optional(),
    summary: z.string().trim().min(1).max(5000).optional(),
    content: z.string().trim().min(1).max(200000).optional(),
    acknowledgmentDueDays: z.coerce.number().int().min(1).max(365).optional(),
    changeNotes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field must be provided',
  });

export const submitReviewBodySchema = z
  .object({
    reviewerIds: z.array(uuid).min(1, 'At least one reviewer is required'),
    approverIds: z.array(uuid).min(1, 'At least one approver is required'),
  })
  .strict();

export const reviewIdParamsSchema = z
  .object({
    versionId: uuid,
    reviewId: uuid,
  })
  .strict();

export const approvalIdParamsSchema = z
  .object({
    versionId: uuid,
    approvalId: uuid,
  })
  .strict();

export const submitReviewDecisionBodySchema = z
  .object({
    decision: z.enum(['APPROVED', 'CHANGES_REQUESTED']),
    comments: z.string().trim().max(5000).optional(),
  })
  .strict()
  .refine(
    (v) => v.decision !== 'CHANGES_REQUESTED' || Boolean(v.comments && v.comments.trim().length > 0),
    {
      message: 'Comments are required when requesting changes',
      path: ['comments'],
    },
  );

export const submitApprovalDecisionBodySchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    comments: z.string().trim().max(5000).optional(),
  })
  .strict()
  .refine((v) => v.decision !== 'REJECTED' || Boolean(v.comments && v.comments.trim().length > 0), {
    message: 'Comments are required when rejecting a policy version',
    path: ['comments'],
  });

export const reassignReviewerBodySchema = z
  .object({
    newReviewerId: uuid,
    reason: z.string().trim().min(3, 'Reassignment reason must be at least 3 characters').max(1000),
  })
  .strict();

export const reassignApproverBodySchema = z
  .object({
    newApproverId: uuid,
    reason: z.string().trim().min(3, 'Reassignment reason must be at least 3 characters').max(1000),
  })
  .strict();

const isoDateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

export const audienceTargetInputSchema = z
  .object({
    targetType: z.enum(['ALL_EMPLOYEES', 'DEPARTMENT']),
    departmentId: uuid.optional(),
  })
  .strict()
  .refine(
    (t) =>
      (t.targetType === 'ALL_EMPLOYEES' && t.departmentId === undefined) ||
      (t.targetType === 'DEPARTMENT' && t.departmentId !== undefined),
    {
      message: 'DEPARTMENT targets require departmentId; ALL_EMPLOYEES must not include departmentId',
    },
  );

export const publishVersionBodySchema = z
  .object({
    effectiveDate: isoDateString,
    expiryDate: isoDateString.optional(),
    audienceTargets: z.array(audienceTargetInputSchema).min(1, 'At least one audience target is required'),
    requiresAcknowledgment: z.boolean().default(true),
    acknowledgmentWaiverReason: z.string().trim().max(2000).optional(),
  })
  .strict()
  .refine(
    (v) => !v.expiryDate || v.expiryDate >= v.effectiveDate,
    {
      message: 'expiryDate must be on or after effectiveDate',
      path: ['expiryDate'],
    },
  )
  .refine(
    (v) =>
      v.requiresAcknowledgment
        ? v.acknowledgmentWaiverReason === undefined
        : Boolean(v.acknowledgmentWaiverReason && v.acknowledgmentWaiverReason.trim().length >= 3),
    {
      message:
        'acknowledgmentWaiverReason (min 3 chars) is required when requiresAcknowledgment is false, and must be omitted otherwise',
      path: ['acknowledgmentWaiverReason'],
    },
  );

export const archivePolicyBodySchema = z
  .object({
    reason: z.string().trim().min(3, 'Archive reason must be at least 3 characters').max(2000),
  })
  .strict();

export type ListPoliciesQuery = z.infer<typeof listPoliciesQuerySchema>;
export type CreatePolicyBody = z.infer<typeof createPolicyBodySchema>;
export type UpdatePolicyBody = z.infer<typeof updatePolicyBodySchema>;
export type CreateVersionBody = z.infer<typeof createVersionBodySchema>;
export type UpdateVersionBody = z.infer<typeof updateVersionBodySchema>;
export type SubmitReviewBody = z.infer<typeof submitReviewBodySchema>;
export type SubmitReviewDecisionBody = z.infer<typeof submitReviewDecisionBodySchema>;
export type SubmitApprovalDecisionBody = z.infer<typeof submitApprovalDecisionBodySchema>;
export type ReassignReviewerBody = z.infer<typeof reassignReviewerBodySchema>;
export type ReassignApproverBody = z.infer<typeof reassignApproverBodySchema>;
export type PublishVersionBody = z.infer<typeof publishVersionBodySchema>;
export type ArchivePolicyBody = z.infer<typeof archivePolicyBodySchema>;

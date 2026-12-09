import { Router } from 'express';
import {
  authenticate,
  requireAnyPermission,
  requirePermission,
} from '../../common/middleware/authenticate';
import { validate } from '../../common/middleware/validate';
import {
  approvalIdParamsSchema,
  archivePolicyBodySchema,
  createPolicyBodySchema,
  createVersionBodySchema,
  listPoliciesQuerySchema,
  policyIdParamsSchema,
  policyVersionIdParamsSchema,
  publishVersionBodySchema,
  reassignApproverBodySchema,
  reassignReviewerBodySchema,
  reviewIdParamsSchema,
  submitApprovalDecisionBodySchema,
  submitReviewBodySchema,
  submitReviewDecisionBodySchema,
  updatePolicyBodySchema,
  updateVersionBodySchema,
} from './dtos/policy.dto';
import { acknowledgmentsController } from '../acknowledgments/acknowledgments.routes';
import { documentsController } from '../documents/documents.routes';
import {
  attachDocumentBodySchema,
  versionDocumentParamsSchema,
} from '../documents/dtos/document.dto';
import {
  policiesController as controller,
  policiesRepository as repo,
  policiesService as service,
  policyPublicationService as publicationService,
  policyWorkflowService as workflowService,
} from './policies.container';

export const policiesRouter = Router();
policiesRouter.use(authenticate);

policiesRouter.get(
  '/',
  requireAnyPermission(['policy:read', 'policy:read_all']),
  validate({ query: listPoliciesQuerySchema }),
  controller.list,
);

policiesRouter.post(
  '/',
  requirePermission('policy:create'),
  validate({ body: createPolicyBodySchema }),
  controller.create,
);

policiesRouter.get(
  '/:id',
  requireAnyPermission(['policy:read', 'policy:read_all']),
  validate({ params: policyIdParamsSchema }),
  controller.getById,
);

policiesRouter.patch(
  '/:id',
  requirePermission('policy:edit'),
  validate({ params: policyIdParamsSchema, body: updatePolicyBodySchema }),
  controller.update,
);

policiesRouter.get(
  '/:id/versions',
  requireAnyPermission(['policy:read', 'policy:read_all']),
  validate({ params: policyIdParamsSchema }),
  controller.listVersions,
);

policiesRouter.post(
  '/:id/versions',
  requirePermission('policy:create'),
  validate({ params: policyIdParamsSchema, body: createVersionBodySchema }),
  controller.createVersion,
);

policiesRouter.post(
  '/:id/archive',
  requirePermission('policy:archive'),
  validate({ params: policyIdParamsSchema, body: archivePolicyBodySchema }),
  controller.archivePolicy,
);

export const policyVersionsRouter = Router();
policyVersionsRouter.use(authenticate);

policyVersionsRouter.get(
  '/:versionId',
  requireAnyPermission(['policy:read', 'policy:read_all']),
  validate({ params: policyVersionIdParamsSchema }),
  controller.getVersionById,
);

policyVersionsRouter.patch(
  '/:versionId',
  requirePermission('policy:edit'),
  validate({ params: policyVersionIdParamsSchema, body: updateVersionBodySchema }),
  controller.updateVersion,
);

policyVersionsRouter.post(
  '/:versionId/submit-review',
  requirePermission('policy:submit_review'),
  validate({ params: policyVersionIdParamsSchema, body: submitReviewBodySchema }),
  controller.submitForReview,
);

policyVersionsRouter.post(
  '/:versionId/reviews',
  requirePermission('policy:review'),
  validate({ params: policyVersionIdParamsSchema, body: submitReviewDecisionBodySchema }),
  controller.submitReviewDecision,
);

policyVersionsRouter.post(
  '/:versionId/reviews/:reviewId/reassign',
  requirePermission('policy:reassign_reviewer'),
  validate({ params: reviewIdParamsSchema, body: reassignReviewerBodySchema }),
  controller.reassignReviewer,
);

policyVersionsRouter.post(
  '/:versionId/approvals',
  requirePermission('policy:approve'),
  validate({ params: policyVersionIdParamsSchema, body: submitApprovalDecisionBodySchema }),
  controller.submitApprovalDecision,
);

policyVersionsRouter.post(
  '/:versionId/approvals/:approvalId/reassign',
  requirePermission('policy:reassign_approver'),
  validate({ params: approvalIdParamsSchema, body: reassignApproverBodySchema }),
  controller.reassignApprover,
);

policyVersionsRouter.post(
  '/:versionId/publish',
  requirePermission('policy:publish'),
  validate({ params: policyVersionIdParamsSchema, body: publishVersionBodySchema }),
  controller.publishVersion,
);

policyVersionsRouter.post(
  '/:versionId/cancel-schedule',
  requirePermission('policy:publish'),
  validate({ params: policyVersionIdParamsSchema }),
  controller.cancelSchedule,
);

policyVersionsRouter.post(
  '/:versionId/acknowledge',
  requirePermission('policy:acknowledge'),
  validate({ params: policyVersionIdParamsSchema }),
  acknowledgmentsController.acknowledge,
);

policyVersionsRouter.get(
  '/:versionId/acknowledgments',
  requireAnyPermission(['policy:read', 'policy:read_all']),
  validate({ params: policyVersionIdParamsSchema }),
  acknowledgmentsController.listForVersion,
);

policyVersionsRouter.get(
  '/:versionId/documents',
  requireAnyPermission(['policy:read', 'policy:read_all']),
  validate({ params: policyVersionIdParamsSchema }),
  documentsController.listForVersion,
);

policyVersionsRouter.post(
  '/:versionId/documents',
  requirePermission('policy:edit'),
  validate({ params: policyVersionIdParamsSchema, body: attachDocumentBodySchema }),
  documentsController.attachToVersion,
);

policyVersionsRouter.delete(
  '/:versionId/documents/:documentId',
  requirePermission('policy:edit'),
  validate({ params: versionDocumentParamsSchema }),
  documentsController.detachFromVersion,
);

export {
  service as policiesService,
  workflowService as policyWorkflowService,
  publicationService as policyPublicationService,
  repo as policiesRepository,
};

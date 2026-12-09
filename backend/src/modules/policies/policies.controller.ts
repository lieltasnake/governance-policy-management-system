import type { NextFunction, Request, Response } from 'express';
import type {
  ArchivePolicyBody,
  CreatePolicyBody,
  CreateVersionBody,
  ListPoliciesQuery,
  PublishVersionBody,
  ReassignApproverBody,
  ReassignReviewerBody,
  SubmitApprovalDecisionBody,
  SubmitReviewBody,
  SubmitReviewDecisionBody,
  UpdatePolicyBody,
  UpdateVersionBody,
} from './dtos/policy.dto';
import { PoliciesService } from './policies.service';
import { PolicyPublicationService } from './publication.service';
import { PolicyWorkflowService } from './workflow.service';

export class PoliciesController {
  constructor(
    private readonly service: PoliciesService,
    private readonly workflowService: PolicyWorkflowService,
    private readonly publicationService: PolicyPublicationService,
  ) {}

  private getActor(req: Request) {
    const actor = req.user!;
    return {
      id: actor.id,
      email: actor.email,
      roles: actor.roles,
      permissions: actor.permissions,
    };
  }

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.list(
        req.query as unknown as ListPoliciesQuery,
        this.getActor(req),
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const policy = await this.service.getById(req.params.id as string, this.getActor(req));
      res.json({ success: true, data: policy });
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const policy = await this.service.create(
        req.body as CreatePolicyBody,
        this.getActor(req),
      );
      res.status(201).json({ success: true, data: policy });
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const policy = await this.service.update(
        req.params.id as string,
        req.body as UpdatePolicyBody,
        this.getActor(req),
      );
      res.json({ success: true, data: policy });
    } catch (err) {
      next(err);
    }
  };

  listVersions = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const versions = await this.service.listVersions(
        req.params.id as string,
        this.getActor(req),
      );
      res.json({ success: true, data: versions });
    } catch (err) {
      next(err);
    }
  };

  createVersion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.service.createVersion(
        req.params.id as string,
        req.body as CreateVersionBody,
        this.getActor(req),
      );
      res.status(201).json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  getVersionById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.service.getVersionById(
        req.params.versionId as string,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  updateVersion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.service.updateVersion(
        req.params.versionId as string,
        req.body as UpdateVersionBody,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  submitForReview = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.service.submitForReview(
        req.params.versionId as string,
        req.body as SubmitReviewBody,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  submitReviewDecision = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.workflowService.submitReviewDecision(
        req.params.versionId as string,
        req.body as SubmitReviewDecisionBody,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  submitApprovalDecision = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.workflowService.submitApprovalDecision(
        req.params.versionId as string,
        req.body as SubmitApprovalDecisionBody,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  reassignReviewer = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.workflowService.reassignReviewer(
        req.params.versionId as string,
        req.params.reviewId as string,
        req.body as ReassignReviewerBody,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  reassignApprover = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.workflowService.reassignApprover(
        req.params.versionId as string,
        req.params.approvalId as string,
        req.body as ReassignApproverBody,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  publishVersion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.publicationService.publish(
        req.params.versionId as string,
        req.body as PublishVersionBody,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  cancelSchedule = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const version = await this.publicationService.cancelSchedule(
        req.params.versionId as string,
        this.getActor(req),
      );
      res.json({ success: true, data: version });
    } catch (err) {
      next(err);
    }
  };

  archivePolicy = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const policy = await this.publicationService.archivePolicy(
        req.params.id as string,
        req.body as ArchivePolicyBody,
        this.getActor(req),
      );
      res.json({ success: true, data: policy });
    } catch (err) {
      next(err);
    }
  };
}

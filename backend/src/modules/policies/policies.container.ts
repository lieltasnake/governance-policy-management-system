import { PrismaClient } from '@prisma/client';
import { PoliciesController } from './policies.controller';
import { PoliciesRepository } from './policies.repository';
import { PoliciesService } from './policies.service';
import { PolicyPublicationService } from './publication.service';
import { PolicyWorkflowService } from './workflow.service';

const prisma = new PrismaClient();
export const policiesRepository = new PoliciesRepository(prisma);
export const policiesService = new PoliciesService(prisma, policiesRepository);
export const policyWorkflowService = new PolicyWorkflowService(prisma, policiesRepository);
export const policyPublicationService = new PolicyPublicationService(prisma, policiesRepository);
export const policiesController = new PoliciesController(
  policiesService,
  policyWorkflowService,
  policyPublicationService,
);

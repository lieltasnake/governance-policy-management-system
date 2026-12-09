import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../../common/middleware/authenticate';
import { AcknowledgmentsController } from './acknowledgments.controller';
import { AcknowledgmentsService } from './acknowledgments.service';

const prisma = new PrismaClient();
const service = new AcknowledgmentsService(prisma);
const controller = new AcknowledgmentsController(service);

export const acknowledgmentsRouter = Router();
acknowledgmentsRouter.use(authenticate);

acknowledgmentsRouter.get(
  '/my-pending',
  requirePermission('policy:acknowledge'),
  controller.myPending,
);

export { service as acknowledgmentsService, controller as acknowledgmentsController };

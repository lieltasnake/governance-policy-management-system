import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../../common/middleware/authenticate';
import { validate } from '../../common/middleware/validate';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { listAuditLogsQuerySchema } from './dtos/audit.dto';

const prisma = new PrismaClient();
const service = new AuditService(prisma);
const controller = new AuditController(service);

export const auditRouter = Router();
auditRouter.use(authenticate);

// Append-only: only GET is exposed; no PUT/PATCH/DELETE endpoints exist
auditRouter.get(
  '/',
  requirePermission('audit:read'),
  validate({ query: listAuditLogsQuerySchema }),
  controller.list,
);

export { service as auditService };

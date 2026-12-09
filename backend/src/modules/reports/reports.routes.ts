import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../../common/middleware/authenticate';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

const prisma = new PrismaClient();
const service = new ReportsService(prisma);
const controller = new ReportsController(service);

export const reportsRouter = Router();
reportsRouter.use(authenticate);

reportsRouter.get('/compliance', requirePermission('report:read'), controller.compliance);

export { service as reportsService };

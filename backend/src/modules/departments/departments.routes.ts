import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../../common/middleware/authenticate';
import { validate } from '../../common/middleware/validate';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';
import {
  createDepartmentBodySchema,
  departmentIdParamsSchema,
  listDepartmentsQuerySchema,
  updateDepartmentBodySchema,
} from './dtos/department.dto';

const prisma = new PrismaClient();
const service = new DepartmentsService(prisma);
const controller = new DepartmentsController(service);

export const departmentsRouter = Router();
departmentsRouter.use(authenticate);

departmentsRouter.get('/', validate({ query: listDepartmentsQuerySchema }), controller.list);
departmentsRouter.get('/:id', validate({ params: departmentIdParamsSchema }), controller.getById);
departmentsRouter.post(
  '/',
  requirePermission('department:manage'),
  validate({ body: createDepartmentBodySchema }),
  controller.create,
);
departmentsRouter.patch(
  '/:id',
  requirePermission('department:manage'),
  validate({ params: departmentIdParamsSchema, body: updateDepartmentBodySchema }),
  controller.update,
);

export { service as departmentsService };

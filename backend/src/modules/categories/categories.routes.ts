import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../../common/middleware/authenticate';
import { validate } from '../../common/middleware/validate';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';
import {
  categoryIdParamsSchema,
  createCategoryBodySchema,
  listCategoriesQuerySchema,
  updateCategoryBodySchema,
} from './dtos/category.dto';

const prisma = new PrismaClient();
const service = new CategoriesService(prisma);
const controller = new CategoriesController(service);

export const categoriesRouter = Router();
categoriesRouter.use(authenticate);

categoriesRouter.get('/', validate({ query: listCategoriesQuerySchema }), controller.list);
categoriesRouter.get('/:id', validate({ params: categoryIdParamsSchema }), controller.getById);
categoriesRouter.post(
  '/',
  requirePermission('category:manage'),
  validate({ body: createCategoryBodySchema }),
  controller.create,
);
categoriesRouter.patch(
  '/:id',
  requirePermission('category:manage'),
  validate({ params: categoryIdParamsSchema, body: updateCategoryBodySchema }),
  controller.update,
);

export { service as categoriesService };

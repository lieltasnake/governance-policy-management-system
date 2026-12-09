import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { authenticate, requirePermission } from '../../common/middleware/authenticate';
import { validate } from '../../common/middleware/validate';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import {
  createUserBodySchema,
  listUsersQuerySchema,
  replaceRolesBodySchema,
  updateUserBodySchema,
  userIdParamsSchema,
} from './dtos/user.dto';

const prisma = new PrismaClient();
const repo = new UsersRepository(prisma);
const service = new UsersService(prisma, repo);
const controller = new UsersController(service);

export const usersRouter = Router();

usersRouter.use(authenticate);

usersRouter.get(
  '/',
  requirePermission('user:read'),
  validate({ query: listUsersQuerySchema }),
  controller.list,
);

usersRouter.post(
  '/',
  requirePermission('user:manage'),
  validate({ body: createUserBodySchema }),
  controller.create,
);

usersRouter.get(
  '/:id',
  requirePermission('user:read'),
  validate({ params: userIdParamsSchema }),
  controller.getById,
);

usersRouter.patch(
  '/:id',
  requirePermission('user:manage'),
  validate({ params: userIdParamsSchema, body: updateUserBodySchema }),
  controller.update,
);

usersRouter.put(
  '/:id/roles',
  requirePermission('role:assign'),
  validate({ params: userIdParamsSchema, body: replaceRolesBodySchema }),
  controller.replaceRoles,
);

export const rolesRouter = Router();
rolesRouter.use(authenticate);
rolesRouter.get('/', requirePermission('user:read'), controller.listRoles);

export { service as usersService, repo as usersRepository };

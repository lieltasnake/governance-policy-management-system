import { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../common/middleware/authenticate';
import { validate } from '../../common/middleware/validate';
import {
  listNotificationsQuerySchema,
  notificationIdParamsSchema,
} from './dtos/notification.dto';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

const prisma = new PrismaClient();
const service = new NotificationsService(prisma);
const controller = new NotificationsController(service);

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);

notificationsRouter.get('/', validate({ query: listNotificationsQuerySchema }), controller.list);
notificationsRouter.get('/unread-count', controller.unreadCount);
notificationsRouter.patch('/read-all', controller.markAllRead);
notificationsRouter.patch(
  '/:id/read',
  validate({ params: notificationIdParamsSchema }),
  controller.markRead,
);

export { service as notificationsService };

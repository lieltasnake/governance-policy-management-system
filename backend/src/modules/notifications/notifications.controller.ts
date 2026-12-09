import type { NextFunction, Request, Response } from 'express';
import type { ListNotificationsQuery } from './dtos/notification.dto';
import { NotificationsService } from './notifications.service';

export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.listForUser(
        req.user!.id,
        req.query as unknown as ListNotificationsQuery,
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  unreadCount = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.getUnreadCount(req.user!.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  markRead = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const notification = await this.service.markAsRead(
        req.params.id as string,
        req.user!.id,
      );
      res.json({ success: true, data: notification });
    } catch (err) {
      next(err);
    }
  };

  markAllRead = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.markAllAsRead(req.user!.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}

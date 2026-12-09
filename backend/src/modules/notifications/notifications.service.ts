import { Prisma, PrismaClient } from '@prisma/client';
import { ForbiddenError, NotFoundError } from '../../common/errors/appError';
import type { ListNotificationsQuery } from './dtos/notification.dto';

export class NotificationsService {
  constructor(private readonly prisma: PrismaClient) {}

  async listForUser(userId: string, query: ListNotificationsQuery) {
    const where: Prisma.NotificationWhereInput = { userId };
    if (query.unreadOnly !== undefined) {
      where.isRead = !query.unreadOnly;
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async getUnreadCount(userId: string): Promise<{ unreadCount: number }> {
    const unreadCount = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { unreadCount };
  }

  async markAsRead(notificationId: string, userId: string) {
    const existing = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });
    if (!existing) {
      throw new NotFoundError('Notification not found', 'NOTIFICATION_NOT_FOUND');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenError('You cannot modify another user notification', 'FORBIDDEN');
    }

    if (existing.isRead) {
      return existing;
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });
  }

  async markAllAsRead(userId: string): Promise<{ updatedCount: number }> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updatedCount: result.count };
  }
}

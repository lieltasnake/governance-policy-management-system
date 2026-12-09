import { z } from 'zod';

const uuid = z.string().uuid();

export const listNotificationsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    unreadOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();

export const notificationIdParamsSchema = z.object({ id: uuid }).strict();

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

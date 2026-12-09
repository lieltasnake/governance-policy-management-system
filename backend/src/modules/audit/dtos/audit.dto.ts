import { z } from 'zod';

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

export const listAuditLogsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    actorId: uuid.optional(),
    action: z.string().trim().min(1).max(128).optional(),
    entityType: z.string().trim().min(1).max(64).optional(),
    entityId: uuid.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
  })
  .strict();

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;

import { z } from 'zod';

export const refreshBodySchema = z.object({}).strict();

export const refreshSchema = { body: refreshBodySchema };

export type RefreshInput = z.infer<typeof refreshBodySchema>;
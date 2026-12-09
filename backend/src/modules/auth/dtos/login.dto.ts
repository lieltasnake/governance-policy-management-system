import { z } from 'zod';

export const loginBodySchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  password: z.string().min(1),
}).strict();

export const loginSchema = { body: loginBodySchema };

export type LoginInput = z.infer<typeof loginBodySchema>;
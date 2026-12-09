import { z } from 'zod';

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12).max(128),
}).strict();

export const changePasswordSchema = { body: changePasswordBodySchema };

export type ChangePasswordInput = z.infer<typeof changePasswordBodySchema>;
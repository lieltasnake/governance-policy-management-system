import { z } from 'zod';

const uuid = z.string().uuid();

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().min(1).max(100).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  role: z.string().trim().min(1).max(64).optional(),
  departmentId: uuid.optional(),
}).strict();

export const userIdParamsSchema = z.object({
  id: uuid,
}).strict();

export const createUserBodySchema = z.object({
  employeeCode: z.string().trim().min(1).max(64),
  email: z.string().trim().toLowerCase().email().max(255),
  fullName: z.string().trim().min(1).max(255),
  departmentId: uuid.nullable().optional(),
  password: z.string().min(12).max(128),
  roleIds: z.array(uuid).min(1).optional(),
}).strict();

export const updateUserBodySchema = z.object({
  employeeCode: z.string().trim().min(1).max(64).optional(),
  email: z.string().trim().toLowerCase().email().max(255).optional(),
  fullName: z.string().trim().min(1).max(255).optional(),
  departmentId: uuid.nullable().optional(),
  isActive: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, {
  message: 'At least one field must be provided',
});

export const replaceRolesBodySchema = z.object({
  roleIds: z.array(uuid).min(1),
}).strict();

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type CreateUserBody = z.infer<typeof createUserBodySchema>;
export type UpdateUserBody = z.infer<typeof updateUserBodySchema>;
export type ReplaceRolesBody = z.infer<typeof replaceRolesBodySchema>;

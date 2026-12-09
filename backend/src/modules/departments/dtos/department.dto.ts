import { z } from 'zod';

const uuid = z.string().uuid();

export const listDepartmentsQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();

export const departmentIdParamsSchema = z.object({ id: uuid }).strict();

export const createDepartmentBodySchema = z
  .object({
    name: z.string().trim().min(1).max(128),
    code: z.string().trim().min(1).max(64).transform((v) => v.toUpperCase()),
    description: z.string().trim().max(2000).optional(),
  })
  .strict();

export const updateDepartmentBodySchema = z
  .object({
    name: z.string().trim().min(1).max(128).optional(),
    code: z.string().trim().min(1).max(64).transform((v) => v.toUpperCase()).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field must be provided',
  });

export type ListDepartmentsQuery = z.infer<typeof listDepartmentsQuerySchema>;
export type CreateDepartmentBody = z.infer<typeof createDepartmentBodySchema>;
export type UpdateDepartmentBody = z.infer<typeof updateDepartmentBodySchema>;

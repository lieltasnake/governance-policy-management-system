import { z } from 'zod';

const uuid = z.string().uuid();

export const listCategoriesQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();

export const categoryIdParamsSchema = z.object({ id: uuid }).strict();

export const createCategoryBodySchema = z
  .object({
    name: z.string().trim().min(1).max(128),
    code: z.string().trim().min(1).max(64).transform((v) => v.toUpperCase()),
    description: z.string().trim().max(2000).optional(),
  })
  .strict();

export const updateCategoryBodySchema = z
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

export type ListCategoriesQuery = z.infer<typeof listCategoriesQuerySchema>;
export type CreateCategoryBody = z.infer<typeof createCategoryBodySchema>;
export type UpdateCategoryBody = z.infer<typeof updateCategoryBodySchema>;

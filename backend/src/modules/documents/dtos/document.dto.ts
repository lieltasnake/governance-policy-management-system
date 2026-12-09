import { z } from 'zod';

const uuid = z.string().uuid();

export const documentIdParamsSchema = z.object({ id: uuid }).strict();

export const versionDocumentParamsSchema = z
  .object({
    versionId: uuid,
    documentId: uuid,
  })
  .strict();

export const attachDocumentBodySchema = z
  .object({
    documentId: uuid,
    displayOrder: z.coerce.number().int().min(0).max(1000).default(0),
  })
  .strict();

export type AttachDocumentBody = z.infer<typeof attachDocumentBodySchema>;

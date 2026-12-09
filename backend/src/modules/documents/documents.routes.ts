import { PrismaClient } from '@prisma/client';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer, { MulterError } from 'multer';
import { ValidationError } from '../../common/errors/appError';
import { authenticate, requirePermission } from '../../common/middleware/authenticate';
import { validate } from '../../common/middleware/validate';
import { policiesService } from '../policies/policies.container';
import { DocumentsController } from './documents.controller';
import { DocumentsService, MAX_DOCUMENT_SIZE_BYTES } from './documents.service';
import { documentIdParamsSchema } from './dtos/document.dto';

const prisma = new PrismaClient();
const service = new DocumentsService(prisma, policiesService);
const controller = new DocumentsController(service);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOCUMENT_SIZE_BYTES,
    files: 1,
  },
}).single('file');

function handleMulterUpload(req: Request, res: Response, next: NextFunction): void {
  uploadMiddleware(req, res, (err: unknown) => {
    if (err instanceof MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new ValidationError(
            'File exceeds maximum allowed size of 10 MB',
            [{ field: 'file', message: 'Max file size is 10 MB' }],
            'FILE_TOO_LARGE',
          ),
        );
        return;
      }
      next(new ValidationError(err.message, [{ field: 'file', message: err.message }], 'UPLOAD_ERROR'));
      return;
    }
    if (err) {
      next(err);
      return;
    }
    next();
  });
}

export const documentsRouter = Router();
documentsRouter.use(authenticate);

documentsRouter.post(
  '/',
  requirePermission('document:upload'),
  handleMulterUpload,
  controller.upload,
);

documentsRouter.get(
  '/:id/download',
  validate({ params: documentIdParamsSchema }),
  controller.download,
);

export { service as documentsService, controller as documentsController };

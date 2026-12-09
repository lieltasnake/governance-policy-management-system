import type { NextFunction, Request, Response } from 'express';
import type { AttachDocumentBody } from './dtos/document.dto';
import { DocumentsService } from './documents.service';

export class DocumentsController {
  constructor(private readonly service: DocumentsService) {}

  private getActor(req: Request) {
    const actor = req.user!;
    return {
      id: actor.id,
      email: actor.email,
      roles: actor.roles,
      permissions: actor.permissions,
    };
  }

  upload = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const doc = await this.service.upload(req.file, this.getActor(req));
      res.status(201).json({ success: true, data: doc });
    } catch (err) {
      next(err);
    }
  };

  attachToVersion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const link = await this.service.attachToVersion(
        req.params.versionId as string,
        req.body as AttachDocumentBody,
        this.getActor(req),
      );
      res.status(201).json({ success: true, data: link });
    } catch (err) {
      next(err);
    }
  };

  detachFromVersion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      await this.service.detachFromVersion(
        req.params.versionId as string,
        req.params.documentId as string,
        this.getActor(req),
      );
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  };

  listForVersion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const docs = await this.service.listForVersion(
        req.params.versionId as string,
        this.getActor(req),
      );
      res.json({ success: true, data: docs });
    } catch (err) {
      next(err);
    }
  };

  download = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const file = await this.service.getDownloadStream(
        req.params.id as string,
        this.getActor(req),
      );
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Length', String(file.sizeBytes));
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      file.stream.on('error', next);
      file.stream.pipe(res);
    } catch (err) {
      next(err);
    }
  };
}

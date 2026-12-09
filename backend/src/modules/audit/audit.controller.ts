import type { NextFunction, Request, Response } from 'express';
import { AuditService } from './audit.service';
import type { ListAuditLogsQuery } from './dtos/audit.dto';

export class AuditController {
  constructor(private readonly service: AuditService) {}

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.list(req.query as unknown as ListAuditLogsQuery);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}

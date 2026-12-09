import type { NextFunction, Request, Response } from 'express';
import { ReportsService } from './reports.service';

export class ReportsController {
  constructor(private readonly service: ReportsService) {}

  compliance = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const report = await this.service.getComplianceReport();
      res.json({ success: true, data: report });
    } catch (err) {
      next(err);
    }
  };
}

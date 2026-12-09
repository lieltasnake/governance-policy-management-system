import type { NextFunction, Request, Response } from 'express';
import { AcknowledgmentsService } from './acknowledgments.service';

export class AcknowledgmentsController {
  constructor(private readonly service: AcknowledgmentsService) {}

  private getActor(req: Request) {
    const actor = req.user!;
    return {
      id: actor.id,
      email: actor.email,
      roles: actor.roles,
      permissions: actor.permissions,
    };
  }

  acknowledge = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress || 'unknown';
      const userAgent = req.get('user-agent') ?? null;
      const ack = await this.service.acknowledge(
        req.params.versionId as string,
        this.getActor(req),
        { ipAddress, userAgent },
      );
      res.status(201).json({ success: true, data: ack });
    } catch (err) {
      next(err);
    }
  };

  myPending = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await this.service.getMyPending(this.getActor(req));
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  };

  listForVersion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const report = await this.service.listForVersion(
        req.params.versionId as string,
        this.getActor(req),
      );
      res.json({ success: true, data: report });
    } catch (err) {
      next(err);
    }
  };
}

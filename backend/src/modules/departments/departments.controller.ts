import type { NextFunction, Request, Response } from 'express';
import type {
  CreateDepartmentBody,
  ListDepartmentsQuery,
  UpdateDepartmentBody,
} from './dtos/department.dto';
import { DepartmentsService } from './departments.service';

export class DepartmentsController {
  constructor(private readonly service: DepartmentsService) {}

  private getActor(req: Request) {
    const actor = req.user!;
    return {
      id: actor.id,
      email: actor.email,
      roles: actor.roles,
      permissions: actor.permissions,
    };
  }

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await this.service.list(req.query as unknown as ListDepartmentsQuery);
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dept = await this.service.getById(req.params.id as string);
      res.json({ success: true, data: dept });
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dept = await this.service.create(req.body as CreateDepartmentBody, this.getActor(req));
      res.status(201).json({ success: true, data: dept });
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dept = await this.service.update(
        req.params.id as string,
        req.body as UpdateDepartmentBody,
        this.getActor(req),
      );
      res.json({ success: true, data: dept });
    } catch (err) {
      next(err);
    }
  };
}

import type { NextFunction, Request, Response } from 'express';
import { CategoriesService } from './categories.service';
import type {
  CreateCategoryBody,
  ListCategoriesQuery,
  UpdateCategoryBody,
} from './dtos/category.dto';

export class CategoriesController {
  constructor(private readonly service: CategoriesService) {}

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
      const items = await this.service.list(req.query as unknown as ListCategoriesQuery);
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const cat = await this.service.getById(req.params.id as string);
      res.json({ success: true, data: cat });
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const cat = await this.service.create(req.body as CreateCategoryBody, this.getActor(req));
      res.status(201).json({ success: true, data: cat });
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const cat = await this.service.update(
        req.params.id as string,
        req.body as UpdateCategoryBody,
        this.getActor(req),
      );
      res.json({ success: true, data: cat });
    } catch (err) {
      next(err);
    }
  };
}

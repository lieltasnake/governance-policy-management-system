import type { Request, Response, NextFunction } from 'express';
import { UsersService } from './users.service';
import type { ListUsersQuery, CreateUserBody, UpdateUserBody, ReplaceRolesBody } from './dtos/user.dto';

export class UsersController {
  constructor(private readonly service: UsersService) {}

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.list(req.query as unknown as ListUsersQuery);
      res.json({ success: true, data: result });
    } catch (err) { next(err); }
  };

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await this.service.getById(req.params.id as string);
      res.json({ success: true, data: user });
    } catch (err) { next(err); }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = req.user!;
      const user = await this.service.create(req.body as CreateUserBody, {
        id: actor.id,
        email: actor.email,
        roles: actor.roles,
        permissions: actor.permissions,
      });
      res.status(201).json({ success: true, data: user });
    } catch (err) { next(err); }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = req.user!;
      const user = await this.service.update(req.params.id as string, req.body as UpdateUserBody, {
        id: actor.id,
        email: actor.email,
        roles: actor.roles,
        permissions: actor.permissions,
      });
      res.json({ success: true, data: user });
    } catch (err) { next(err); }
  };

  replaceRoles = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = req.user!;
      const user = await this.service.replaceRoles(req.params.id as string, (req.body as ReplaceRolesBody).roleIds, {
        id: actor.id,
        email: actor.email,
        roles: actor.roles,
        permissions: actor.permissions,
      });
      res.json({ success: true, data: user });
    } catch (err) { next(err); }
  };

  listRoles = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const roles = await this.service.listRoles();
      res.json({ success: true, data: roles });
    } catch (err) { next(err); }
  };
}

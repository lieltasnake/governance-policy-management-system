import { AuditActorType, Prisma, PrismaClient } from '@prisma/client';
import { ConflictError, NotFoundError } from '../../common/errors/appError';
import type { Actor } from '../users/users.service';
import type {
  CreateDepartmentBody,
  ListDepartmentsQuery,
  UpdateDepartmentBody,
} from './dtos/department.dto';

export class DepartmentsService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(query: ListDepartmentsQuery) {
    const where: Prisma.DepartmentWhereInput = {};
    if (query.isActive !== undefined) where.isActive = query.isActive;
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { code: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    return this.prisma.department.findMany({
      where,
      orderBy: [{ name: 'asc' }],
    });
  }

  async getById(id: string) {
    const dept = await this.prisma.department.findUnique({
      where: { id },
      include: {
        _count: { select: { users: true, policies: true } },
      },
    });
    if (!dept) throw new NotFoundError('Department not found', 'DEPARTMENT_NOT_FOUND');
    return dept;
  }

  async create(body: CreateDepartmentBody, actor: Actor) {
    const existing = await this.prisma.department.findFirst({
      where: {
        OR: [
          { name: { equals: body.name, mode: 'insensitive' } },
          { code: { equals: body.code, mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, code: true },
    });
    if (existing) {
      throw new ConflictError('Department name or code already exists', 'DEPARTMENT_CONFLICT');
    }

    return this.prisma.$transaction(async (tx) => {
      const dept = await tx.department.create({
        data: {
          name: body.name,
          code: body.code,
          description: body.description ?? null,
          isActive: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'DEPARTMENT_CREATED',
          entityType: 'department',
          entityId: dept.id,
          afterState: {
            name: dept.name,
            code: dept.code,
            isActive: dept.isActive,
          } as Prisma.InputJsonValue,
        },
      });

      return dept;
    });
  }

  async update(id: string, body: UpdateDepartmentBody, actor: Actor) {
    const existing = await this.prisma.department.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Department not found', 'DEPARTMENT_NOT_FOUND');

    if (body.name !== undefined || body.code !== undefined) {
      const conflict = await this.prisma.department.findFirst({
        where: {
          id: { not: id },
          OR: [
            ...(body.name !== undefined ? [{ name: { equals: body.name, mode: 'insensitive' as const } }] : []),
            ...(body.code !== undefined ? [{ code: { equals: body.code, mode: 'insensitive' as const } }] : []),
          ],
        },
        select: { id: true },
      });
      if (conflict) {
        throw new ConflictError('Department name or code already exists', 'DEPARTMENT_CONFLICT');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.department.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.code !== undefined ? { code: body.code } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        },
      });

      const action =
        body.isActive === false && existing.isActive
          ? 'DEPARTMENT_DEACTIVATED'
          : body.isActive === true && !existing.isActive
            ? 'DEPARTMENT_REACTIVATED'
            : 'DEPARTMENT_UPDATED';

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action,
          entityType: 'department',
          entityId: id,
          beforeState: {
            name: existing.name,
            code: existing.code,
            isActive: existing.isActive,
          } as Prisma.InputJsonValue,
          afterState: {
            name: updated.name,
            code: updated.code,
            isActive: updated.isActive,
          } as Prisma.InputJsonValue,
        },
      });

      return updated;
    });
  }
}

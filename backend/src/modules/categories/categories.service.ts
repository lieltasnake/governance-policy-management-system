import { AuditActorType, Prisma, PrismaClient } from '@prisma/client';
import { ConflictError, NotFoundError } from '../../common/errors/appError';
import type { Actor } from '../users/users.service';
import type {
  CreateCategoryBody,
  ListCategoriesQuery,
  UpdateCategoryBody,
} from './dtos/category.dto';

export class CategoriesService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(query: ListCategoriesQuery) {
    const where: Prisma.PolicyCategoryWhereInput = {};
    if (query.isActive !== undefined) where.isActive = query.isActive;
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { code: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    return this.prisma.policyCategory.findMany({
      where,
      orderBy: [{ name: 'asc' }],
    });
  }

  async getById(id: string) {
    const cat = await this.prisma.policyCategory.findUnique({
      where: { id },
      include: {
        _count: { select: { policies: true } },
      },
    });
    if (!cat) throw new NotFoundError('Policy category not found', 'CATEGORY_NOT_FOUND');
    return cat;
  }

  async create(body: CreateCategoryBody, actor: Actor) {
    const existing = await this.prisma.policyCategory.findFirst({
      where: {
        OR: [
          { name: { equals: body.name, mode: 'insensitive' } },
          { code: { equals: body.code, mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictError('Policy category name or code already exists', 'CATEGORY_CONFLICT');
    }

    return this.prisma.$transaction(async (tx) => {
      const cat = await tx.policyCategory.create({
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
          action: 'CATEGORY_CREATED',
          entityType: 'policy_category',
          entityId: cat.id,
          afterState: {
            name: cat.name,
            code: cat.code,
            isActive: cat.isActive,
          } as Prisma.InputJsonValue,
        },
      });

      return cat;
    });
  }

  async update(id: string, body: UpdateCategoryBody, actor: Actor) {
    const existing = await this.prisma.policyCategory.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Policy category not found', 'CATEGORY_NOT_FOUND');

    if (body.name !== undefined || body.code !== undefined) {
      const conflict = await this.prisma.policyCategory.findFirst({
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
        throw new ConflictError('Policy category name or code already exists', 'CATEGORY_CONFLICT');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.policyCategory.update({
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
          ? 'CATEGORY_DEACTIVATED'
          : body.isActive === true && !existing.isActive
            ? 'CATEGORY_REACTIVATED'
            : 'CATEGORY_UPDATED';

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action,
          entityType: 'policy_category',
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

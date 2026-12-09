import { Prisma, PrismaClient } from '@prisma/client';

export interface ListUsersParams {
  page: number;
  pageSize: number;
  q?: string;
  isActive?: boolean;
  role?: string;
  departmentId?: string;
}

const userSelect = {
  id: true,
  employeeCode: true,
  email: true,
  fullName: true,
  departmentId: true,
  isActive: true,
  mustChangePassword: true,
  deactivatedAt: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  department: { select: { id: true, name: true, code: true } },
  userRoles: { select: { role: { select: { id: true, name: true } } } },
} satisfies Prisma.UserSelect;

export type UserRecord = Prisma.UserGetPayload<{ select: typeof userSelect }>;

export class UsersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(params: ListUsersParams): Promise<{ items: UserRecord[]; total: number }> {
    const where: Prisma.UserWhereInput = {};
    if (params.q) {
      where.OR = [
        { email: { contains: params.q, mode: 'insensitive' } },
        { fullName: { contains: params.q, mode: 'insensitive' } },
        { employeeCode: { contains: params.q, mode: 'insensitive' } },
      ];
    }
    if (params.isActive !== undefined) where.isActive = params.isActive;
    if (params.departmentId) where.departmentId = params.departmentId;
    if (params.role) where.userRoles = { some: { role: { name: params.role } } };

    const [total, items] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: userSelect,
        orderBy: [{ createdAt: 'desc' }],
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);
    return { items, total };
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({ where: { id }, select: userSelect });
  }

  async findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  }

  async findByEmployeeCode(employeeCode: string) {
    return this.prisma.user.findUnique({ where: { employeeCode } });
  }

  async findDepartmentById(id: string) {
    return this.prisma.department.findUnique({ where: { id }, select: { id: true, isActive: true } });
  }

  async listRoles() {
    return this.prisma.role.findMany({
      select: { id: true, name: true, description: true },
      orderBy: { name: 'asc' },
    });
  }

  async findRolesByIds(ids: string[]) {
    return this.prisma.role.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  }

  async getRoleByName(name: string) {
    return this.prisma.role.findUnique({ where: { name }, select: { id: true, name: true } });
  }
}

export { userSelect };

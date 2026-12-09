import { AuditActorType, Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../auth/tokens/argon';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../common/errors/appError';
import { UsersRepository, UserRecord } from './users.repository';
import type { CreateUserBody, ListUsersQuery, UpdateUserBody } from './dtos/user.dto';

const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

function orgToday(timeZone: string): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return new Date(`${y}-${m}-${d}T00:00:00.000Z`);
}

function addDays(date: Date, days: number): Date {
  const out = new Date(date);
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

export interface Actor {
  id: string;
  email: string;
  roles: string[];
  permissions: string[];
}

export function toUserDto(user: UserRecord) {
  return {
    id: user.id,
    employeeCode: user.employeeCode,
    email: user.email,
    fullName: user.fullName,
    departmentId: user.departmentId,
    department: user.department,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    deactivatedAt: user.deactivatedAt,
    lastLoginAt: user.lastLoginAt,
    roles: user.userRoles.map((ur) => ur.role.name),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export class UsersService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly repo: UsersRepository,
  ) {}

  async list(query: ListUsersQuery) {
    const { items, total } = await this.repo.list(query);
    return {
      items: items.map(toUserDto),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async getById(id: string) {
    const user = await this.repo.findById(id);
    if (!user) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    return toUserDto(user);
  }

  async listRoles() {
    return this.repo.listRoles();
  }

  async create(body: CreateUserBody, actor: Actor) {
    const existingEmail = await this.repo.findByEmail(body.email);
    if (existingEmail) throw new ConflictError('Email already in use', 'EMAIL_CONFLICT');
    const existingCode = await this.repo.findByEmployeeCode(body.employeeCode);
    if (existingCode) throw new ConflictError('Employee code already in use', 'EMPLOYEE_CODE_CONFLICT');

    let departmentId: string | null = null;
    if (body.departmentId) {
      const dept = await this.repo.findDepartmentById(body.departmentId);
      if (!dept) throw new ValidationError('Department not found', [{ field: 'departmentId', message: 'Department not found' }], 'INVALID_DEPARTMENT');
      if (!dept.isActive) throw new ValidationError('Department is inactive', [{ field: 'departmentId', message: 'Department is inactive' }], 'INACTIVE_DEPARTMENT');
      departmentId = dept.id;
    }

    const employeeRole = await this.repo.getRoleByName('EMPLOYEE');
    if (!employeeRole) throw new Error('EMPLOYEE role missing; seed database');

    const requestedRoleIds = new Set(body.roleIds ?? []);
    requestedRoleIds.add(employeeRole.id);
    const roles = await this.repo.findRolesByIds([...requestedRoleIds]);
    if (roles.length !== requestedRoleIds.size) {
      throw new ValidationError('One or more roles not found', [{ field: 'roleIds', message: 'Unknown role id' }], 'INVALID_ROLE');
    }
    // guard: ensure EMPLOYEE present
    if (!roles.some((r) => r.name === 'EMPLOYEE')) {
      throw new ValidationError('EMPLOYEE role is mandatory', [{ field: 'roleIds', message: 'EMPLOYEE role is mandatory' }], 'EMPLOYEE_ROLE_REQUIRED');
    }

    const passwordHash = await hashPassword(body.password);
    const today = orgToday(env.ORG_TIMEZONE);

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          employeeCode: body.employeeCode,
          email: body.email.toLowerCase(),
          passwordHash,
          fullName: body.fullName,
          departmentId,
          isActive: true,
          mustChangePassword: true,
        },
      });

      await tx.userRole.createMany({
        data: [...requestedRoleIds].map((roleId) => ({ userId: user.id, roleId, assignedBy: actor.id })),
        skipDuplicates: true,
      });

      await this.enrollMatchingPublishedPolicies(tx, user.id, departmentId, today, 'NEW_HIRE_ONBOARDING');

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'USER_CREATED',
          entityType: 'user',
          entityId: user.id,
          afterState: {
            email: user.email,
            employeeCode: user.employeeCode,
            departmentId,
            roles: roles.map((r) => r.name),
            mustChangePassword: true,
          } as Prisma.InputJsonValue,
        },
      });

      return user;
    });

    const full = await this.repo.findById(created.id);
    if (!full) throw new NotFoundError('User not found after create', 'USER_NOT_FOUND');
    return toUserDto(full);
  }

  async update(id: string, body: UpdateUserBody, actor: Actor) {
    const existing = await this.repo.findById(id);
    if (!existing) throw new NotFoundError('User not found', 'USER_NOT_FOUND');

    if (body.isActive === false && id === actor.id) {
      throw new ForbiddenError('You cannot deactivate your own account', 'SELF_DEACTIVATION_FORBIDDEN');
    }

    if (body.email && body.email.toLowerCase() !== existing.email.toLowerCase()) {
      const conflict = await this.repo.findByEmail(body.email);
      if (conflict && conflict.id !== id) throw new ConflictError('Email already in use', 'EMAIL_CONFLICT');
    }
    if (body.employeeCode && body.employeeCode !== existing.employeeCode) {
      const conflict = await this.repo.findByEmployeeCode(body.employeeCode);
      if (conflict && conflict.id !== id) throw new ConflictError('Employee code already in use', 'EMPLOYEE_CODE_CONFLICT');
    }

    let nextDepartmentId = existing.departmentId;
    if (body.departmentId !== undefined) {
      if (body.departmentId === null) {
        nextDepartmentId = null;
      } else {
        const dept = await this.repo.findDepartmentById(body.departmentId);
        if (!dept) throw new ValidationError('Department not found', [{ field: 'departmentId', message: 'Department not found' }], 'INVALID_DEPARTMENT');
        if (!dept.isActive) throw new ValidationError('Department is inactive', [{ field: 'departmentId', message: 'Department is inactive' }], 'INACTIVE_DEPARTMENT');
        nextDepartmentId = dept.id;
      }
    }

    const wasActive = existing.isActive;
    const willBeActive = body.isActive ?? existing.isActive;
    const departmentChanged = body.departmentId !== undefined && nextDepartmentId !== existing.departmentId;
    const deactivating = wasActive && !willBeActive;
    const reactivating = !wasActive && willBeActive;
    const today = orgToday(env.ORG_TIMEZONE);

    await this.prisma.$transaction(async (tx) => {
      const data: Prisma.UserUpdateInput = {};
      if (body.employeeCode !== undefined) data.employeeCode = body.employeeCode;
      if (body.email !== undefined) data.email = body.email.toLowerCase();
      if (body.fullName !== undefined) data.fullName = body.fullName;
      if (body.departmentId !== undefined) data.department = body.departmentId ? { connect: { id: body.departmentId } } : { disconnect: true };
      if (body.isActive !== undefined) {
        data.isActive = body.isActive;
        data.deactivatedAt = body.isActive ? null : new Date();
      }

      await tx.user.update({ where: { id }, data });

      if (deactivating) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date(), revocationReason: 'USER_DEACTIVATED' },
        });

        await tx.policyReview.updateMany({
          where: { reviewerId: id, decision: 'PENDING', assignmentStatus: { in: ['ACTIVE', 'QUEUED'] as any } },
          data: { assignmentStatus: 'CANCELLED' as any },
        });
        await tx.policyApproval.updateMany({
          where: { approverId: id, decision: 'PENDING', assignmentStatus: { in: ['ACTIVE', 'QUEUED'] as any } },
          data: { assignmentStatus: 'CANCELLED' as any },
        });

        await this.notifyGovernanceAdmins(tx, {
          type: 'USER_DEACTIVATED_ASSIGNMENTS_CANCELLED',
          title: 'User deactivated',
          message: `User ${existing.email} was deactivated. Pending review/approval assignments were cancelled.`,
          entityType: 'user',
          entityId: id,
        });
      }

      if (reactivating || (willBeActive && departmentChanged)) {
        const source = reactivating ? 'NEW_HIRE_ONBOARDING' : 'DEPARTMENT_TRANSFER';
        await this.enrollMatchingPublishedPolicies(tx, id, nextDepartmentId, today, source as any);
      }

      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: deactivating ? 'USER_DEACTIVATED' : reactivating ? 'USER_REACTIVATED' : 'USER_UPDATED',
          entityType: 'user',
          entityId: id,
          beforeState: {
            email: existing.email,
            employeeCode: existing.employeeCode,
            fullName: existing.fullName,
            departmentId: existing.departmentId,
            isActive: existing.isActive,
          } as Prisma.InputJsonValue,
          afterState: {
            email: body.email?.toLowerCase() ?? existing.email,
            employeeCode: body.employeeCode ?? existing.employeeCode,
            fullName: body.fullName ?? existing.fullName,
            departmentId: nextDepartmentId,
            isActive: willBeActive,
          } as Prisma.InputJsonValue,
        },
      });
    });

    const full = await this.repo.findById(id);
    if (!full) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    return toUserDto(full);
  }

  async replaceRoles(id: string, roleIds: string[], actor: Actor) {
    const existing = await this.repo.findById(id);
    if (!existing) throw new NotFoundError('User not found', 'USER_NOT_FOUND');

    const uniqueRoleIds = [...new Set(roleIds)];
    const roles = await this.repo.findRolesByIds(uniqueRoleIds);
    if (roles.length !== uniqueRoleIds.length) {
      throw new ValidationError('One or more roles not found', [{ field: 'roleIds', message: 'Unknown role id' }], 'INVALID_ROLE');
    }

    const hasEmployee = roles.some((r) => r.name === 'EMPLOYEE');
    if (!hasEmployee) {
      throw new ValidationError('EMPLOYEE role cannot be removed', [{ field: 'roleIds', message: 'EMPLOYEE role is mandatory' }], 'EMPLOYEE_ROLE_REQUIRED');
    }

    const hasSuperAdmin = roles.some((r) => r.name === 'SUPER_ADMIN');
    const existingHasSuperAdmin = existing.userRoles.some((ur) => ur.role.name === 'SUPER_ADMIN');
    if (id === actor.id && existingHasSuperAdmin && !hasSuperAdmin) {
      throw new ForbiddenError('You cannot remove your own SUPER_ADMIN role', 'SELF_SUPER_ADMIN_REMOVAL_FORBIDDEN');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: id, roleId: { notIn: uniqueRoleIds } } });
      await tx.userRole.createMany({
        data: uniqueRoleIds.map((roleId) => ({ userId: id, roleId, assignedBy: actor.id })),
        skipDuplicates: true,
      });
      await tx.auditLog.create({
        data: {
          actorType: AuditActorType.USER,
          actorId: actor.id,
          actorEmailSnapshot: actor.email,
          action: 'USER_ROLES_REPLACED',
          entityType: 'user',
          entityId: id,
          beforeState: { roles: existing.userRoles.map((ur) => ur.role.name) } as Prisma.InputJsonValue,
          afterState: { roles: roles.map((r) => r.name) } as Prisma.InputJsonValue,
        },
      });
    });

    const full = await this.repo.findById(id);
    if (!full) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    return toUserDto(full);
  }

  private async enrollMatchingPublishedPolicies(
    tx: Prisma.TransactionClient,
    userId: string,
    departmentId: string | null,
    today: Date,
    sourceType: 'NEW_HIRE_ONBOARDING' | 'DEPARTMENT_TRANSFER',
  ): Promise<void> {
    const published = await tx.policyVersion.findMany({
      where: {
        status: 'PUBLISHED',
        policy: { isArchived: false },
        OR: [
          { audienceTargets: { some: { targetType: 'ALL_EMPLOYEES' } } },
          ...(departmentId
            ? [{ audienceTargets: { some: { targetType: 'DEPARTMENT' as const, departmentId } } }]
            : []),
        ],
      },
      select: {
        id: true,
        requiresAcknowledgment: true,
        acknowledgmentDueDays: true,
      },
    });

    for (const v of published) {
      const exists = await tx.policyAudienceMember.findUnique({
        where: { policyVersionId_userId: { policyVersionId: v.id, userId } },
        select: { id: true },
      });
      if (exists) continue;
      await tx.policyAudienceMember.create({
        data: {
          policyVersionId: v.id,
          userId,
          departmentIdSnapshot: departmentId,
          sourceType,
          dueDate: v.requiresAcknowledgment ? addDays(today, v.acknowledgmentDueDays) : null,
        },
      });
    }
  }

  private async notifyGovernanceAdmins(
    tx: Prisma.TransactionClient,
    payload: { type: string; title: string; message: string; entityType: string; entityId: string },
  ): Promise<void> {
    const admins = await tx.user.findMany({
      where: { isActive: true, userRoles: { some: { role: { name: 'GOVERNANCE_ADMIN' } } } },
      select: { id: true },
    });
    if (admins.length === 0) return;
    await tx.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        entityType: payload.entityType,
        entityId: payload.entityId,
      })),
    });
  }
}



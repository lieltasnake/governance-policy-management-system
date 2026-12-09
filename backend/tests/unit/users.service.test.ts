import { describe, expect, it, vi, beforeEach } from 'vitest';
import { UsersService } from '../../src/modules/users/users.service';

function makeRepo(overrides: any = {}) {
  return {
    list: vi.fn(),
    findById: vi.fn(),
    findByEmail: vi.fn(),
    findByEmployeeCode: vi.fn(),
    findDepartmentById: vi.fn(),
    listRoles: vi.fn(),
    findRolesByIds: vi.fn(),
    getRoleByName: vi.fn(),
    ...overrides,
  };
}

function makePrisma() {
  return {
    $transaction: vi.fn(async (fn: any) => fn({
      user: { create: vi.fn().mockResolvedValue({ id: 'u-new' }), update: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      userRole: { createMany: vi.fn(), deleteMany: vi.fn() },
      refreshToken: { updateMany: vi.fn() },
      policyReview: { updateMany: vi.fn() },
      policyApproval: { updateMany: vi.fn() },
      policyVersion: { findMany: vi.fn().mockResolvedValue([]) },
      policyAudienceMember: { findUnique: vi.fn(), create: vi.fn() },
      notification: { createMany: vi.fn() },
      auditLog: { create: vi.fn() },
    })),
  } as any;
}

const actor = { id: 'admin-1', email: 'admin@gpms.local', roles: ['SUPER_ADMIN'], permissions: ['user:manage','role:assign'] };

describe('UsersService', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('lists users with pagination', async () => {
    const repo = makeRepo();
    repo.list.mockResolvedValue({ items: [{ id: 'u1', employeeCode: 'E1', email: 'a@b.com', fullName: 'A', departmentId: null, department: null, isActive: true, mustChangePassword: false, deactivatedAt: null, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date(), userRoles: [{ role: { id: 'r1', name: 'EMPLOYEE' } }] }], total: 1 });
    const svc = new UsersService(makePrisma(), repo as any);
    const res = await svc.list({ page: 1, pageSize: 20 } as any);
    expect(res.total).toBe(1);
    expect(res.items[0].roles).toEqual(['EMPLOYEE']);
  });

  it('blocks self-deactivation', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue({ id: 'admin-1', email: 'admin@gpms.local', employeeCode: 'A1', fullName: 'Admin', departmentId: null, isActive: true, userRoles: [{ role: { name: 'SUPER_ADMIN' } }] });
    const svc = new UsersService(makePrisma(), repo as any);
    await expect(svc.update('admin-1', { isActive: false } as any, actor as any)).rejects.toMatchObject({ code: 'SELF_DEACTIVATION_FORBIDDEN' });
  });

  it('rejects role replacement without EMPLOYEE', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue({ id: 'u1', email: 'u@x.com', userRoles: [{ role: { name: 'EMPLOYEE' } }] });
    repo.findRolesByIds.mockResolvedValue([{ id: 'r2', name: 'SUPER_ADMIN' }]);
    const svc = new UsersService(makePrisma(), repo as any);
    await expect(svc.replaceRoles('u1', ['r2'], actor as any)).rejects.toMatchObject({ code: 'EMPLOYEE_ROLE_REQUIRED' });
  });

  it('blocks removing own SUPER_ADMIN role', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue({ id: 'admin-1', email: 'admin@gpms.local', userRoles: [{ role: { name: 'SUPER_ADMIN' } }, { role: { name: 'EMPLOYEE' } }] });
    repo.findRolesByIds.mockResolvedValue([{ id: 'r-emp', name: 'EMPLOYEE' }]);
    const svc = new UsersService(makePrisma(), repo as any);
    await expect(svc.replaceRoles('admin-1', ['r-emp'], actor as any)).rejects.toMatchObject({ code: 'SELF_SUPER_ADMIN_REMOVAL_FORBIDDEN' });
  });

  it('rejects create with duplicate email', async () => {
    const repo = makeRepo();
    repo.findByEmail.mockResolvedValue({ id: 'existing' });
    const svc = new UsersService(makePrisma(), repo as any);
    await expect(svc.create({ employeeCode: 'E1', email: 'a@b.com', fullName: 'A', password: 'Password123!' } as any, actor as any)).rejects.toMatchObject({ code: 'EMAIL_CONFLICT' });
  });

  it('rejects create with inactive department', async () => {
    const repo = makeRepo();
    repo.findByEmail.mockResolvedValue(null);
    repo.findByEmployeeCode.mockResolvedValue(null);
    repo.findDepartmentById.mockResolvedValue({ id: 'd1', isActive: false });
    const svc = new UsersService(makePrisma(), repo as any);
    await expect(svc.create({ employeeCode: 'E1', email: 'a@b.com', fullName: 'A', password: 'Password123!', departmentId: 'd1' } as any, actor as any)).rejects.toMatchObject({ code: 'INACTIVE_DEPARTMENT' });
  });
});


import argon2 from 'argon2';
import { describe, expect, it, vi } from 'vitest';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  ROLES,
  seedDatabase,
  validateBootstrapPassword,
} from '../../prisma/seed';

interface MockSeedContext {
  mockPrisma: {
    $transaction: ReturnType<typeof vi.fn>;
  };
  mockTx: {
    role: { upsert: ReturnType<typeof vi.fn> };
    permission: { upsert: ReturnType<typeof vi.fn> };
    rolePermission: {
      deleteMany: ReturnType<typeof vi.fn>;
      createMany: ReturnType<typeof vi.fn>;
    };
    userRole: {
      findFirst: ReturnType<typeof vi.fn>;
      createMany: ReturnType<typeof vi.fn>;
    };
    user: { create: ReturnType<typeof vi.fn> };
    auditLog: { create: ReturnType<typeof vi.fn> };
  };
  createdUsers: Array<Record<string, unknown>>;
  createdUserRoles: Array<unknown[]>;
  createdAudits: Array<Record<string, unknown>>;
  deleteManyCalls: Array<Record<string, unknown>>;
  createManyPairs: Array<{ roleId: string; permissionId: string }>;
}

function createMockSeedContext(options: { existingSuperAdmin?: boolean } = {}): MockSeedContext {
  const createdUsers: Array<Record<string, unknown>> = [];
  const createdUserRoles: Array<unknown[]> = [];
  const createdAudits: Array<Record<string, unknown>> = [];
  const deleteManyCalls: Array<Record<string, unknown>> = [];
  const createManyPairs: Array<{ roleId: string; permissionId: string }> = [];

  const mockTx = {
    role: {
      upsert: vi.fn(async ({ where }: { where: { name: string } }) => ({
        id: `role-${where.name}`,
        name: where.name,
      })),
    },
    permission: {
      upsert: vi.fn(async ({ where }: { where: { code: string } }) => ({
        id: `perm-${where.code}`,
        code: where.code,
      })),
    },
    rolePermission: {
      deleteMany: vi.fn(async (args: Record<string, unknown>) => {
        deleteManyCalls.push(args);
        return { count: 0 };
      }),
      createMany: vi.fn(async ({ data }: { data: Array<{ roleId: string; permissionId: string }> }) => {
        createManyPairs.push(...data);
        return { count: data.length };
      }),
    },
    userRole: {
      findFirst: vi.fn(async () =>
        options.existingSuperAdmin ? { id: 'existing-super-admin-role-row' } : null,
      ),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => {
        createdUserRoles.push(data);
        return { count: data.length };
      }),
    },
    user: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        createdUsers.push(data);
        return { id: 'admin-uuid-1', email: data.email };
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        createdAudits.push(data);
        return { id: 'audit-uuid-1' };
      }),
    },
  };

  const mockPrisma = {
    $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<void>) => cb(mockTx)),
  };

  return {
    mockPrisma,
    mockTx,
    createdUsers,
    createdUserRoles,
    createdAudits,
    deleteManyCalls,
    createManyPairs,
  };
}

describe('Seed RBAC catalog and idempotency', () => {
  it('defines all 7 architecture roles and 20 canonical permission codes', () => {
    const roleNames = ROLES.map((r) => r.name);
    expect(roleNames).toEqual([
      'SUPER_ADMIN',
      'GOVERNANCE_ADMIN',
      'POLICY_OWNER',
      'REVIEWER',
      'APPROVER',
      'EMPLOYEE',
      'AUDITOR',
    ]);

    expect(PERMISSIONS).toHaveLength(20);
    const permCodes = new Set(PERMISSIONS.map((p) => p.code));

    for (const [role, mapped] of Object.entries(ROLE_PERMISSIONS)) {
      expect(roleNames).toContain(role);
      for (const code of mapped) {
        expect(permCodes.has(code)).toBe(true);
      }
    }

    expect(ROLE_PERMISSIONS.AUDITOR).toEqual(['policy:read_all', 'audit:read', 'report:read']);
    expect(ROLE_PERMISSIONS.EMPLOYEE).toEqual(['policy:read', 'policy:acknowledge']);
  });

  describe('bootstrap password validation', () => {
    it('rejects the example placeholder password', () => {
      expect(() => validateBootstrapPassword('change_me_before_running_seed')).toThrow(
        /example placeholder/i,
      );
    });

    it('rejects whitespace-only passwords', () => {
      expect(() => validateBootstrapPassword('            ')).toThrow(/whitespace-only/i);
    });

    it('rejects passwords shorter than 12 characters', () => {
      expect(() => validateBootstrapPassword('Abcdef123!')).toThrow(/at least 12 characters/i);
    });

    it('rejects weak passwords missing uppercase, lowercase, or number/symbol', () => {
      expect(() => validateBootstrapPassword('alllowercase1234')).toThrow(/uppercase/i);
      expect(() => validateBootstrapPassword('ALLUPPERCASE1234')).toThrow(/uppercase, lowercase/i);
      expect(() => validateBootstrapPassword('NoNumbersOrSymbols')).toThrow(/number or symbol/i);
    });

    it('accepts a valid strong password and does not log password or hash', async () => {
      const ctx = createMockSeedContext({ existingSuperAdmin: false });
      const logs: string[] = [];

      await seedDatabase(ctx.mockPrisma as never, {
        bootstrapAdminEmail: 'secadmin@gpms.gov',
        bootstrapAdminPassword: 'StrongBootstrapPassword!123',
        log: (msg) => logs.push(msg),
      });

      expect(ctx.createdUsers).toHaveLength(1);
      expect(ctx.createdUsers[0]?.email).toBe('secadmin@gpms.gov');
      expect(ctx.createdUsers[0]?.mustChangePassword).toBe(true);
      expect(String(ctx.createdUsers[0]?.passwordHash)).toMatch(/^\$argon2id\$/);
      expect(ctx.createdUserRoles[0]).toEqual([
        { userId: 'admin-uuid-1', roleId: 'role-SUPER_ADMIN', assignedBy: null },
        { userId: 'admin-uuid-1', roleId: 'role-EMPLOYEE', assignedBy: null },
      ]);
      expect(ctx.createdAudits[0]?.actorType).toBe('SYSTEM_JOB');
      expect(ctx.createdAudits[0]?.action).toBe('BOOTSTRAP_SUPER_ADMIN_CREATED');

      for (const line of logs) {
        expect(line).not.toContain('StrongBootstrapPassword!123');
        expect(line).not.toContain('$argon2id$');
      }
    });

    it('generates a random password when none is supplied, prints it once to stdout, and matches the stored hash', async () => {
      const prev = process.env.BOOTSTRAP_ADMIN_PASSWORD;
      delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
      try {
        const ctx = createMockSeedContext({ existingSuperAdmin: false });
        const logs: string[] = [];

        await seedDatabase(ctx.mockPrisma as never, {
          bootstrapAdminEmail: 'secadmin@gpms.gov',
          log: (msg) => logs.push(msg),
        });

        expect(ctx.createdUsers).toHaveLength(1);
        const storedHash = String(ctx.createdUsers[0]?.passwordHash);
        expect(storedHash).toMatch(/^\$argon2id\$/);

        const secretLines = logs.filter((l) => l.includes('One-time bootstrap password:'));
        expect(secretLines).toHaveLength(1);
        expect(secretLines[0]).toContain('secadmin@gpms.gov');

        const printedPassword = secretLines[0]!.split('One-time bootstrap password: ')[1]!.trim();
        expect(printedPassword.length).toBeGreaterThanOrEqual(12);
        await expect(argon2.verify(storedHash, printedPassword)).resolves.toBe(true);

        for (const line of logs) {
          expect(line).not.toContain('$');
        }
      } finally {
        if (prev === undefined) delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
        else process.env.BOOTSTRAP_ADMIN_PASSWORD = prev;
      }
    });
    it('does not print a generated password if the transaction fails', async () => {
      const ctx = createMockSeedContext({ existingSuperAdmin: false });
      ctx.mockTx.auditLog.create.mockRejectedValueOnce(new Error('DB write failed'));
      const logs: string[] = [];

      await expect(
        seedDatabase(ctx.mockPrisma as never, {
          bootstrapAdminEmail: 'secadmin@gpms.gov',
          log: (msg) => logs.push(msg),
        }),
      ).rejects.toThrow('DB write failed');

      expect(logs).toEqual([]);
    });

    it('allows idempotent rerun when SUPER_ADMIN already exists without requiring or validating password', async () => {
      const ctx = createMockSeedContext({ existingSuperAdmin: true });
      const logs: string[] = [];

      await seedDatabase(ctx.mockPrisma as never, {
        bootstrapAdminPassword: 'change_me_before_running_seed',
        log: (msg) => logs.push(msg),
      });

      expect(ctx.mockTx.user.create).not.toHaveBeenCalled();
      expect(ctx.mockTx.userRole.createMany).not.toHaveBeenCalled();
      expect(logs.some((l) => l.includes('already exists'))).toBe(true);
    });
  });

  describe('role-permission synchronization', () => {
    it('deletes obsolete mappings per role and inserts desired mappings inside one transaction', async () => {
      const ctx = createMockSeedContext({ existingSuperAdmin: true });

      await seedDatabase(ctx.mockPrisma as never, {
        rolePermissions: {
          AUDITOR: ['policy:read_all', 'audit:read'],
          EMPLOYEE: ['policy:read', 'policy:acknowledge'],
        },
        log: () => {},
      });

      expect(ctx.mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.deleteManyCalls).toEqual([
        {
          where: {
            roleId: 'role-AUDITOR',
            permissionId: { notIn: ['perm-policy:read_all', 'perm-audit:read'] },
          },
        },
        {
          where: {
            roleId: 'role-EMPLOYEE',
            permissionId: { notIn: ['perm-policy:read', 'perm-policy:acknowledge'] },
          },
        },
      ]);
      expect(ctx.createManyPairs).toEqual([
        { roleId: 'role-AUDITOR', permissionId: 'perm-policy:read_all' },
        { roleId: 'role-AUDITOR', permissionId: 'perm-audit:read' },
        { roleId: 'role-EMPLOYEE', permissionId: 'perm-policy:read' },
        { roleId: 'role-EMPLOYEE', permissionId: 'perm-policy:acknowledge' },
      ]);
      // Does not touch user_roles or users when SUPER_ADMIN already exists
      expect(ctx.mockTx.user.create).not.toHaveBeenCalled();
      expect(ctx.mockTx.userRole.createMany).not.toHaveBeenCalled();
    });

    it('handles an empty desired permission list by deleting all mappings for that role only', async () => {
      const ctx = createMockSeedContext({ existingSuperAdmin: true });

      await seedDatabase(ctx.mockPrisma as never, {
        rolePermissions: {
          AUDITOR: [],
          EMPLOYEE: ['policy:read'],
        },
        log: () => {},
      });

      expect(ctx.deleteManyCalls).toEqual([
        {
          where: {
            roleId: 'role-AUDITOR',
          },
        },
        {
          where: {
            roleId: 'role-EMPLOYEE',
            permissionId: { notIn: ['perm-policy:read'] },
          },
        },
      ]);
      expect(ctx.createManyPairs).toEqual([
        { roleId: 'role-EMPLOYEE', permissionId: 'perm-policy:read' },
      ]);
    });
  });
});




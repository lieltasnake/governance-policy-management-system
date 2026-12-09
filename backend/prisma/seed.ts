import crypto from 'node:crypto';
import { AuditActorType, Prisma, PrismaClient } from '@prisma/client';
import argon2 from 'argon2';

export interface RoleDefinition {
  name: string;
  description: string;
}

export interface PermissionDefinition {
  code: string;
  description: string;
}

export const ROLES: readonly RoleDefinition[] = [
  {
    name: 'SUPER_ADMIN',
    description: 'System and security administrator',
  },
  {
    name: 'GOVERNANCE_ADMIN',
    description: 'Compliance program manager',
  },
  {
    name: 'POLICY_OWNER',
    description: 'Policy author and maintainer',
  },
  {
    name: 'REVIEWER',
    description: 'Subject-matter expert reviewer',
  },
  {
    name: 'APPROVER',
    description: 'Executive or committee approver',
  },
  {
    name: 'EMPLOYEE',
    description: 'General staff member (mandatory baseline role)',
  },
  {
    name: 'AUDITOR',
    description: 'Strictly read-only compliance auditor',
  },
] as const;

export const PERMISSIONS: readonly PermissionDefinition[] = [
  { code: 'user:read', description: 'View user directory' },
  { code: 'user:manage', description: 'Create, update, deactivate/reactivate users' },
  { code: 'role:assign', description: 'Assign/revoke non-baseline roles' },
  { code: 'department:manage', description: 'Create/update departments' },
  { code: 'category:manage', description: 'Create/update policy categories' },
  { code: 'policy:read', description: 'Read resource-scoped policies' },
  { code: 'policy:read_all', description: 'Read all policies/versions regardless of department' },
  { code: 'policy:create', description: 'Create policies and new draft versions' },
  { code: 'policy:edit', description: 'Edit owned DRAFT/REVISION_REQUIRED versions' },
  { code: 'policy:submit_review', description: 'Submit owned drafts for review' },
  { code: 'policy:review', description: 'Submit review decisions on assigned versions' },
  { code: 'policy:approve', description: 'Submit approval decisions on assigned versions' },
  { code: 'policy:reassign_reviewer', description: 'Reassign pending/deactivated-cancelled reviewer in IN_REVIEW' },
  { code: 'policy:reassign_approver', description: 'Reassign queued/pending/deactivated-cancelled approver' },
  { code: 'policy:publish', description: 'Publish or schedule APPROVED versions, waive acknowledgment, cancel schedule' },
  { code: 'policy:archive', description: 'Archive policies in any non-terminal state' },
  { code: 'policy:acknowledge', description: 'Acknowledge targeted PUBLISHED versions' },
  { code: 'document:upload', description: 'Upload policy attachment files' },
  { code: 'audit:read', description: 'Query immutable audit logs' },
  { code: 'report:read', description: 'View compliance & review reports' },
] as const;

export const ROLE_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  SUPER_ADMIN: ['user:read', 'user:manage', 'role:assign', 'department:manage', 'audit:read'],
  GOVERNANCE_ADMIN: [
    'user:read',
    'department:manage',
    'category:manage',
    'policy:read_all',
    'policy:create',
    'policy:edit',
    'policy:submit_review',
    'policy:reassign_reviewer',
    'policy:reassign_approver',
    'policy:publish',
    'policy:archive',
    'document:upload',
    'audit:read',
    'report:read',
  ],
  POLICY_OWNER: [
    'policy:read',
    'policy:create',
    'policy:edit',
    'policy:submit_review',
    'policy:reassign_reviewer',
    'document:upload',
  ],
  REVIEWER: ['policy:read', 'policy:review'],
  APPROVER: ['policy:read', 'policy:approve'],
  EMPLOYEE: ['policy:read', 'policy:acknowledge'],
  AUDITOR: ['policy:read_all', 'audit:read', 'report:read'],
};

const PLACEHOLDER_BOOTSTRAP_PASSWORD = 'change_me_before_running_seed';
const MIN_BOOTSTRAP_PASSWORD_LENGTH = 12;

export interface SeedOptions {
  bootstrapAdminEmail?: string;
  bootstrapAdminPassword?: string;
  rolePermissions?: Readonly<Record<string, readonly string[]>>;
  log?: (message: string) => void;
}

/**
 * Validates a caller-supplied bootstrap password against minimum enterprise requirements.
 */
export function validateBootstrapPassword(password: string): void {
  if (password.trim().length === 0) {
    throw new Error(
      'Invalid BOOTSTRAP_ADMIN_PASSWORD: cannot be whitespace-only. Provide at least 12 characters with uppercase, lowercase, and a number or symbol, or omit it to generate a random password.',
    );
  }
  if (password === PLACEHOLDER_BOOTSTRAP_PASSWORD) {
    throw new Error(
      'Invalid BOOTSTRAP_ADMIN_PASSWORD: example placeholder "change_me_before_running_seed" is not allowed. Provide at least 12 characters with uppercase, lowercase, and a number or symbol.',
    );
  }
  if (password.length < MIN_BOOTSTRAP_PASSWORD_LENGTH) {
    throw new Error(
      `Invalid BOOTSTRAP_ADMIN_PASSWORD: must be at least ${MIN_BOOTSTRAP_PASSWORD_LENGTH} characters long and include uppercase, lowercase, and a number or symbol.`,
    );
  }
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumberOrSymbol = /[0-9]|[^a-zA-Z0-9\s]/.test(password);

  if (!hasUppercase || !hasLowercase || !hasNumberOrSymbol) {
    throw new Error(
      'Invalid BOOTSTRAP_ADMIN_PASSWORD: must include uppercase, lowercase, and at least one number or symbol.',
    );
  }
}

/**
 * Idempotently seeds roles, permissions, exact role-permission mappings, and
 * the bootstrap SUPER_ADMIN (only if no SUPER_ADMIN exists) inside one transaction.
 */
export async function seedDatabase(
  prisma: PrismaClient,
  options: SeedOptions = {},
): Promise<void> {
  const log = options.log ?? ((msg: string) => console.log(msg));
  const rolePermissionsSource = options.rolePermissions ?? ROLE_PERMISSIONS;

  let createdAdminEmail: string | null = null;
  let generatedPassword: string | null = null;

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // 1. Upsert roles
    const roleMap = new Map<string, string>();
    for (const roleDef of ROLES) {
      const role = await tx.role.upsert({
        where: { name: roleDef.name },
        update: { description: roleDef.description },
        create: { name: roleDef.name, description: roleDef.description },
      });
      roleMap.set(role.name, role.id);
    }

    // 2. Upsert permissions
    const permissionMap = new Map<string, string>();
    for (const permDef of PERMISSIONS) {
      const permission = await tx.permission.upsert({
        where: { code: permDef.code },
        update: { description: permDef.description },
        create: { code: permDef.code, description: permDef.description },
      });
      permissionMap.set(permission.code, permission.id);
    }

    // 3. Synchronize exact role_permissions mappings per role
    const rolePermissionPairs: Array<{ roleId: string; permissionId: string }> = [];
    for (const [roleName, permCodes] of Object.entries(rolePermissionsSource)) {
      const roleId = roleMap.get(roleName);
      if (!roleId) {
        throw new Error(`Missing seeded role: ${roleName}`);
      }

      const desiredPermissionIds: string[] = [];
      for (const permCode of permCodes) {
        const permissionId = permissionMap.get(permCode);
        if (!permissionId) {
          throw new Error(`Missing seeded permission: ${permCode}`);
        }
        desiredPermissionIds.push(permissionId);
        rolePermissionPairs.push({ roleId, permissionId });
      }

      if (desiredPermissionIds.length === 0) {
        await tx.rolePermission.deleteMany({
          where: { roleId },
        });
      } else {
        await tx.rolePermission.deleteMany({
          where: {
            roleId,
            permissionId: { notIn: desiredPermissionIds },
          },
        });
      }
    }

    if (rolePermissionPairs.length > 0) {
      await tx.rolePermission.createMany({
        data: rolePermissionPairs,
        skipDuplicates: true,
      });
    }

    // 4. Bootstrap first SUPER_ADMIN only if none exists
    const superAdminRoleId = roleMap.get('SUPER_ADMIN');
    const employeeRoleId = roleMap.get('EMPLOYEE');
    if (!superAdminRoleId || !employeeRoleId) {
      throw new Error('SUPER_ADMIN and EMPLOYEE roles must exist before bootstrapping admin');
    }

    const existingSuperAdmin = await tx.userRole.findFirst({
      where: { roleId: superAdminRoleId },
      select: { id: true },
    });

    if (existingSuperAdmin) {
      return;
    }

    const adminEmail =
      options.bootstrapAdminEmail?.trim() ||
      process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() ||
      'admin@gpms.local';

    const suppliedPassword =
      options.bootstrapAdminPassword !== undefined
        ? options.bootstrapAdminPassword
        : process.env.BOOTSTRAP_ADMIN_PASSWORD;

    let rawPassword: string;
    if (suppliedPassword !== undefined && suppliedPassword !== '') {
      validateBootstrapPassword(suppliedPassword);
      rawPassword = suppliedPassword;
    } else {
      generatedPassword = crypto.randomBytes(18).toString('base64url');
      rawPassword = generatedPassword;
    }

    const passwordHash = await argon2.hash(rawPassword, { type: argon2.argon2id });

    const adminUser = await tx.user.create({
      data: {
        employeeCode: 'SYS-ADMIN-001',
        email: adminEmail,
        passwordHash,
        fullName: 'System Bootstrap Administrator',
        isActive: true,
        mustChangePassword: true,
      },
    });

    await tx.userRole.createMany({
      data: [
        { userId: adminUser.id, roleId: superAdminRoleId, assignedBy: null },
        { userId: adminUser.id, roleId: employeeRoleId, assignedBy: null },
      ],
      skipDuplicates: true,
    });

    await tx.auditLog.create({
      data: {
        actorType: AuditActorType.SYSTEM_JOB,
        actorId: null,
        actorEmailSnapshot: null,
        action: 'BOOTSTRAP_SUPER_ADMIN_CREATED',
        entityType: 'user',
        entityId: adminUser.id,
        afterState: {
          email: adminUser.email,
          roles: ['SUPER_ADMIN', 'EMPLOYEE'],
          mustChangePassword: true,
        },
      },
    });

    createdAdminEmail = adminUser.email;
  });

  if (!createdAdminEmail) {
    log('Seed: SUPER_ADMIN already exists; skipping bootstrap admin creation.');
  } else if (generatedPassword !== null) {
    log(
      `Seed: Created bootstrap SUPER_ADMIN (${createdAdminEmail}) with mustChangePassword=true. One-time bootstrap password: ${generatedPassword}`,
    );
  } else {
    log(
      `Seed: Created bootstrap SUPER_ADMIN (${createdAdminEmail}) with mustChangePassword=true.`,
    );
  }
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    await seedDatabase(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}

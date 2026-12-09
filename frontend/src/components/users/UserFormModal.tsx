import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { X } from 'lucide-react';
import type { DepartmentSummary, ManagedUser, RoleOption } from '../../types/api';
import { api } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Input, Label } from '../ui/Input';

const uuidOrEmptySchema = z
  .string()
  .trim()
  .refine((v) => v === '' || z.string().uuid().safeParse(v).success, {
    message: 'Department ID must be a valid UUID',
  });

const createUserSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(255),
  employeeCode: z.string().trim().min(1, 'Employee code is required').max(64),
  email: z.string().trim().min(1, 'Email is required').email('Invalid email address').max(255),
  departmentId: uuidOrEmptySchema,
  password: z
    .string()
    .min(12, 'Password must be at least 12 characters')
    .max(128, 'Password must be at most 128 characters'),
  roleIds: z.array(z.string().uuid()).min(1, 'At least one role is required'),
});

const editUserSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(255),
  employeeCode: z.string().trim().min(1, 'Employee code is required').max(64),
  email: z.string().trim().min(1, 'Email is required').email('Invalid email address').max(255),
  departmentId: uuidOrEmptySchema,
});

type CreateFormValues = z.infer<typeof createUserSchema>;
type EditFormValues = z.infer<typeof editUserSchema>;

interface UserFormModalProps {
  mode: 'create' | 'edit';
  user?: ManagedUser | null;
  roles: RoleOption[];
  departments: DepartmentSummary[];
  onClose: () => void;
  onSuccess: (updatedUser: ManagedUser, action: 'created' | 'updated') => void;
}

function formatRoleLabel(roleName: string): string {
  return roleName
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export function UserFormModal({
  mode,
  user,
  roles,
  departments,
  onClose,
  onSuccess,
}: UserFormModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const employeeRole = roles.find((r) => r.name === 'EMPLOYEE');

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      fullName: '',
      employeeCode: '',
      email: '',
      departmentId: '',
      password: '',
      roleIds: employeeRole ? [employeeRole.id] : [],
    },
  });

  const editForm = useForm<EditFormValues>({
    resolver: zodResolver(editUserSchema),
    defaultValues: {
      fullName: user?.fullName ?? '',
      employeeCode: user?.employeeCode ?? '',
      email: user?.email ?? '',
      departmentId: user?.departmentId ?? '',
    },
  });

  useEffect(() => {
    if (mode === 'create' && employeeRole) {
      const current = createForm.getValues('roleIds');
      if (!current.includes(employeeRole.id)) {
        createForm.setValue('roleIds', [employeeRole.id, ...current], { shouldValidate: true });
      }
    }
  }, [mode, employeeRole, createForm]);

  useEffect(() => {
    if (mode === 'edit' && user) {
      editForm.reset({
        fullName: user.fullName,
        employeeCode: user.employeeCode,
        email: user.email,
        departmentId: user.departmentId ?? '',
      });
    }
  }, [mode, user, editForm]);

  const selectedRoleIds = createForm.watch('roleIds');

  function toggleRole(roleId: string) {
    if (employeeRole && roleId === employeeRole.id) {
      return; // EMPLOYEE is mandatory
    }
    const current = createForm.getValues('roleIds');
    const next = current.includes(roleId)
      ? current.filter((id) => id !== roleId)
      : [...current, roleId];
    if (employeeRole && !next.includes(employeeRole.id)) {
      next.unshift(employeeRole.id);
    }
    createForm.setValue('roleIds', next, { shouldValidate: true });
  }

  async function handleCreateSubmit(values: CreateFormValues) {
    setSubmitError(null);
    try {
      const created = await api.createUser({
        fullName: values.fullName,
        employeeCode: values.employeeCode,
        email: values.email,
        departmentId: values.departmentId ? values.departmentId : null,
        password: values.password,
        roleIds: values.roleIds,
      });
      onSuccess(created, 'created');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to create user');
    }
  }

  async function handleEditSubmit(values: EditFormValues) {
    if (!user) return;
    setSubmitError(null);
    try {
      const updated = await api.updateUser(user.id, {
        fullName: values.fullName,
        employeeCode: values.employeeCode,
        email: values.email,
        departmentId: values.departmentId ? values.departmentId : null,
      });
      onSuccess(updated, 'updated');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to update user');
    }
  }

  const isSubmitting =
    mode === 'create' ? createForm.formState.isSubmitting : editForm.formState.isSubmitting;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-form-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-neutral-200 bg-white shadow-elevated max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <div>
            <h2 id="user-form-modal-title" className="text-lg font-semibold text-neutral-900">
              {mode === 'create' ? 'Create User' : 'Edit User'}
            </h2>
            <p className="text-sm text-neutral-500 mt-0.5">
              {mode === 'create'
                ? 'Create a new account. New users must change their temporary password on first login.'
                : `Update profile details for ${user?.fullName}.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="px-6 py-4 space-y-4">
          {submitError && (
            <Alert variant="error" message={submitError} onDismiss={() => setSubmitError(null)} />
          )}

          {mode === 'create' ? (
            <form onSubmit={createForm.handleSubmit(handleCreateSubmit)} className="space-y-4" noValidate>
              <Input
                label="Full Name"
                placeholder="Jane Doe"
                error={createForm.formState.errors.fullName?.message}
                {...createForm.register('fullName')}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Employee Code"
                  placeholder="EMP-001"
                  error={createForm.formState.errors.employeeCode?.message}
                  {...createForm.register('employeeCode')}
                />
                <Input
                  label="Email Address"
                  type="email"
                  placeholder="jane.doe@gpms.gov"
                  error={createForm.formState.errors.email?.message}
                  {...createForm.register('email')}
                />
              </div>
              <Input
                label="Temporary Password"
                type="password"
                placeholder="Minimum 12 characters"
                helperText="User will be required to change this password on first login."
                error={createForm.formState.errors.password?.message}
                {...createForm.register('password')}
              />

              {departments.length > 0 ? (
                <div>
                  <Label htmlFor="create-departmentId">Department (Optional)</Label>
                  <select
                    id="create-departmentId"
                    className="input"
                    {...createForm.register('departmentId')}
                  >
                    <option value="">Unassigned</option>
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name} ({dept.code})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <Input
                  label="Department ID (Optional UUID)"
                  placeholder="Leave blank if unassigned"
                  error={createForm.formState.errors.departmentId?.message}
                  {...createForm.register('departmentId')}
                />
              )}

              <div>
                <Label required>Assigned Roles</Label>
                <div className="mt-2 space-y-2 rounded-lg border border-neutral-200 p-3 max-h-48 overflow-y-auto">
                  {roles.map((role) => {
                    const checked = selectedRoleIds.includes(role.id);
                    const isBaseline = role.name === 'EMPLOYEE';
                    return (
                      <label
                        key={role.id}
                        className="flex items-start gap-3 text-sm cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isBaseline}
                          onChange={() => toggleRole(role.id)}
                          className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-primary-600 focus:ring-primary-500 disabled:opacity-60"
                        />
                        <div>
                          <span className="font-medium text-neutral-900">
                            {formatRoleLabel(role.name)}
                            {isBaseline && (
                              <span className="ml-2 text-xs text-neutral-500">(Required baseline)</span>
                            )}
                          </span>
                          <p className="text-xs text-neutral-500">{role.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
                {createForm.formState.errors.roleIds?.message && (
                  <p className="mt-1.5 text-sm text-error-600" role="alert">
                    {createForm.formState.errors.roleIds.message}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-neutral-200">
                <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={isSubmitting}>
                  Create User
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={editForm.handleSubmit(handleEditSubmit)} className="space-y-4" noValidate>
              <Input
                label="Full Name"
                error={editForm.formState.errors.fullName?.message}
                {...editForm.register('fullName')}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Employee Code"
                  error={editForm.formState.errors.employeeCode?.message}
                  {...editForm.register('employeeCode')}
                />
                <Input
                  label="Email Address"
                  type="email"
                  error={editForm.formState.errors.email?.message}
                  {...editForm.register('email')}
                />
              </div>

              {departments.length > 0 ? (
                <div>
                  <Label htmlFor="edit-departmentId">Department (Optional)</Label>
                  <select
                    id="edit-departmentId"
                    className="input"
                    {...editForm.register('departmentId')}
                  >
                    <option value="">Unassigned</option>
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name} ({dept.code})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <Input
                  label="Department ID (Optional UUID)"
                  placeholder="Leave blank to clear department"
                  error={editForm.formState.errors.departmentId?.message}
                  {...editForm.register('departmentId')}
                />
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-neutral-200">
                <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={isSubmitting}>
                  Save Changes
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

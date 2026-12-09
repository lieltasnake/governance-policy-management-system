import { useMemo, useState } from 'react';
import { Shield, X } from 'lucide-react';
import type { ManagedUser, RoleOption } from '../../types/api';
import { api } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';

interface UserRolesModalProps {
  user: ManagedUser;
  roles: RoleOption[];
  isCurrentUser: boolean;
  onClose: () => void;
  onSuccess: (updatedUser: ManagedUser) => void;
}

function formatRoleLabel(roleName: string): string {
  return roleName
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export function UserRolesModal({
  user,
  roles,
  isCurrentUser,
  onClose,
  onSuccess,
}: UserRolesModalProps) {
  const initialRoleIds = useMemo(
    () => roles.filter((r) => user.roles.includes(r.name)).map((r) => r.id),
    [roles, user.roles],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(initialRoleIds);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const employeeRole = roles.find((r) => r.name === 'EMPLOYEE');
  const superAdminRole = roles.find((r) => r.name === 'SUPER_ADMIN');
  const lockSelfSuperAdmin = isCurrentUser && user.roles.includes('SUPER_ADMIN');

  function toggleRole(role: RoleOption) {
    if (role.name === 'EMPLOYEE') return;
    if (lockSelfSuperAdmin && role.name === 'SUPER_ADMIN') return;

    setSelectedIds((prev) =>
      prev.includes(role.id) ? prev.filter((id) => id !== role.id) : [...prev, role.id],
    );
  }

  async function handleSave() {
    setError(null);
    setIsSaving(true);
    try {
      const nextIds = new Set(selectedIds);
      if (employeeRole) nextIds.add(employeeRole.id);
      if (lockSelfSuperAdmin && superAdminRole) nextIds.add(superAdminRole.id);

      const updated = await api.replaceUserRoles(user.id, { roleIds: [...nextIds] });
      onSuccess(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update roles');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-roles-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-neutral-200 bg-white shadow-elevated max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary-600" aria-hidden="true" />
            <div>
              <h2 id="user-roles-modal-title" className="text-lg font-semibold text-neutral-900">
                Manage Roles
              </h2>
              <p className="text-xs text-neutral-500">
                {user.fullName} ({user.email})
              </p>
            </div>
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
          {error && <Alert variant="error" message={error} onDismiss={() => setError(null)} />}

          <div className="space-y-2.5">
            {roles.map((role) => {
              const isEmployee = role.name === 'EMPLOYEE';
              const isLockedSelfAdmin = lockSelfSuperAdmin && role.name === 'SUPER_ADMIN';
              const disabled = isEmployee || isLockedSelfAdmin;
              const checked = selectedIds.includes(role.id) || isEmployee || isLockedSelfAdmin;

              return (
                <label
                  key={role.id}
                  className="flex items-start gap-3 p-3 rounded-lg border border-neutral-200 hover:bg-neutral-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleRole(role)}
                    className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-primary-600 focus:ring-primary-500 disabled:opacity-60"
                  />
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-neutral-900">
                        {formatRoleLabel(role.name)}
                      </span>
                      {isEmployee && (
                        <span className="text-xs text-neutral-500">Mandatory baseline</span>
                      )}
                      {isLockedSelfAdmin && (
                        <span className="text-xs text-neutral-500">Cannot remove own admin role</span>
                      )}
                    </div>
                    <p className="text-xs text-neutral-500 mt-0.5">{role.description}</p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end gap-3 px-6 py-4 border-t border-neutral-200 bg-neutral-50/50 rounded-b-xl">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="button" variant="primary" loading={isSaving} onClick={handleSave}>
            Save Roles
          </Button>
        </div>
      </div>
    </div>
  );
}

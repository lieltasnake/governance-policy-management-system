import { useEffect, useState } from 'react';
import { Loader2, Shield, X } from 'lucide-react';
import type { ManagedUser } from '../../types/api';
import { api } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface UserDetailsModalProps {
  userId: string;
  initialUser?: ManagedUser | null;
  canManageUsers: boolean;
  canAssignRoles: boolean;
  isCurrentUser: boolean;
  onClose: () => void;
  onEdit: (user: ManagedUser) => void;
  onManageRoles: (user: ManagedUser) => void;
  onToggleStatus: (user: ManagedUser) => void;
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString();
}

function formatRoleLabel(roleName: string): string {
  return roleName
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export function UserDetailsModal({
  userId,
  initialUser,
  canManageUsers,
  canAssignRoles,
  isCurrentUser,
  onClose,
  onEdit,
  onManageRoles,
  onToggleStatus,
}: UserDetailsModalProps) {
  const [user, setUser] = useState<ManagedUser | null>(initialUser ?? null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setError(null);

    api
      .getUser(userId)
      .then((fresh) => {
        if (active) setUser(fresh);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load user details');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-details-modal-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-neutral-200 bg-white shadow-elevated max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <h2 id="user-details-modal-title" className="text-lg font-semibold text-neutral-900">
            User Details
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5">
          {isLoading && !user && (
            <div className="flex items-center justify-center py-10 text-neutral-500">
              <Loader2 className="h-5 w-5 animate-spin mr-2 text-primary-600" aria-hidden="true" />
              Loading user details...
            </div>
          )}

          {error && <Alert variant="error" message={error} />}

          {user && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-neutral-200">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-full bg-primary-100 flex items-center justify-center">
                    <span className="text-lg font-semibold text-primary-700">
                      {user.fullName.charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-neutral-900">{user.fullName}</h3>
                    <p className="text-sm text-neutral-500">{user.email}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={user.isActive ? 'success' : 'error'}>
                    {user.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                  {user.mustChangePassword && (
                    <Badge variant="warning">Password Reset Required</Badge>
                  )}
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-neutral-500">Employee Code</dt>
                  <dd className="mt-1 font-medium text-neutral-900">{user.employeeCode}</dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Department</dt>
                  <dd className="mt-1 font-medium text-neutral-900">
                    {user.department ? `${user.department.name} (${user.department.code})` : 'Unassigned'}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Last Login</dt>
                  <dd className="mt-1 text-neutral-900">{formatDateTime(user.lastLoginAt)}</dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Deactivated At</dt>
                  <dd className="mt-1 text-neutral-900">{formatDateTime(user.deactivatedAt)}</dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Created At</dt>
                  <dd className="mt-1 text-neutral-900">{formatDateTime(user.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Updated At</dt>
                  <dd className="mt-1 text-neutral-900">{formatDateTime(user.updatedAt)}</dd>
                </div>
              </dl>

              <div>
                <p className="text-sm text-neutral-500 mb-2">Assigned Roles</p>
                <div className="flex flex-wrap gap-2">
                  {user.roles.map((role) => (
                    <Badge key={role} variant="primary">
                      <Shield className="h-3 w-3 mr-1" aria-hidden="true" />
                      {formatRoleLabel(role)}
                    </Badge>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 px-6 py-4 border-t border-neutral-200 bg-neutral-50/50 rounded-b-xl">
          {user && canAssignRoles && (
            <Button variant="secondary" size="sm" onClick={() => onManageRoles(user)}>
              Manage Roles
            </Button>
          )}
          {user && canManageUsers && (
            <Button variant="secondary" size="sm" onClick={() => onEdit(user)}>
              Edit User
            </Button>
          )}
          {user && canManageUsers && !isCurrentUser && (
            <Button
              variant={user.isActive ? 'danger' : 'primary'}
              size="sm"
              onClick={() => onToggleStatus(user)}
            >
              {user.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

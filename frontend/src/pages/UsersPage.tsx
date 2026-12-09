import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit,
  Eye,
  Loader2,
  Plus,
  Search,
  Shield,
  UserCheck,
  UserX,
  Users as UsersIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { DepartmentSummary, ManagedUser, RoleOption } from '../types/api';
import { Alert } from '../components/ui/Alert';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardContent } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { UserDetailsModal } from '../components/users/UserDetailsModal';
import { UserFormModal } from '../components/users/UserFormModal';
import { UserRolesModal } from '../components/users/UserRolesModal';
import { UserStatusModal } from '../components/users/UserStatusModal';

function formatRoleLabel(roleName: string): string {
  return roleName
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export function UsersPage() {
  const { user: currentUser, isLoading: authLoading } = useAuth();

  const permissions = currentUser?.permissions ?? [];
  const canReadUsers = permissions.includes('user:read');
  const canManageUsers = permissions.includes('user:manage');
  const canAssignRoles = permissions.includes('role:assign');

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [knownDepartments, setKnownDepartments] = useState<DepartmentSummary[]>([]);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'true' | 'false'>('');
  const [roleFilter, setRoleFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [formModal, setFormModal] = useState<{ mode: 'create' | 'edit'; user?: ManagedUser } | null>(
    null,
  );
  const [detailsUser, setDetailsUser] = useState<ManagedUser | null>(null);
  const [rolesModalUser, setRolesModalUser] = useState<ManagedUser | null>(null);
  const [statusModalUser, setStatusModalUser] = useState<ManagedUser | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchUsers = useCallback(async () => {
    if (!canReadUsers) return;
    setIsLoading(true);
    setError(null);
    try {
      const result = await api.listUsers({
        page,
        pageSize,
        q: debouncedSearch || undefined,
        isActive: statusFilter || undefined,
        role: roleFilter || undefined,
        departmentId: departmentFilter || undefined,
      });

      setUsers(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);

      setKnownDepartments((prev) => {
        const map = new Map<string, DepartmentSummary>(prev.map((d) => [d.id, d]));
        for (const u of result.items) {
          if (u.department) {
            map.set(u.department.id, u.department);
          }
        }
        return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setIsLoading(false);
    }
  }, [canReadUsers, page, pageSize, debouncedSearch, statusFilter, roleFilter, departmentFilter]);

  useEffect(() => {
    if (!authLoading && canReadUsers) {
      fetchUsers();
    }
  }, [authLoading, canReadUsers, fetchUsers]);

  useEffect(() => {
    if (!authLoading && canReadUsers) {
      api
        .listRoles()
        .then(setRoles)
        .catch(() => {
          // Non-blocking: table still renders if /roles fails transiently
        });
    }
  }, [authLoading, canReadUsers]);

  const hasActiveFilters = useMemo(
    () => Boolean(debouncedSearch || statusFilter || roleFilter || departmentFilter),
    [debouncedSearch, statusFilter, roleFilter, departmentFilter],
  );

  function clearFilters() {
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('');
    setRoleFilter('');
    setDepartmentFilter('');
    setPage(1);
  }

  if (!authLoading && !canReadUsers) {
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        <h1 className="text-2xl font-bold text-neutral-900">Users</h1>
        <Alert
          variant="warning"
          title="Access Restricted"
          message="You do not have permission (user:read) to view user management."
        />
      </div>
    );
  }

  const startItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, total);

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">Users</h1>
          <p className="text-neutral-500 mt-1">
            Manage organization accounts, status, and governance roles.
          </p>
        </div>
        {canManageUsers && (
          <Button
            variant="primary"
            onClick={() => setFormModal({ mode: 'create' })}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create User
          </Button>
        )}
      </div>

      {/* Feedback alerts */}
      {successMessage && (
        <Alert
          variant="success"
          message={successMessage}
          onDismiss={() => setSuccessMessage(null)}
        />
      )}

      {error && (
        <Alert
          variant="error"
          title="Unable to load users"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2 relative">
              <Search
                className="h-4 w-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                aria-label="Search users"
                placeholder="Search by name, email, or employee code..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                className="pl-9"
              />
            </div>

            <div>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as '' | 'true' | 'false');
                  setPage(1);
                }}
                className="input"
              >
                <option value="">All Statuses</option>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </div>

            <div>
              <select
                aria-label="Filter by role"
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value);
                  setPage(1);
                }}
                className="input"
              >
                <option value="">All Roles</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.name}>
                    {formatRoleLabel(role.name)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <select
                aria-label="Filter by department"
                value={departmentFilter}
                onChange={(e) => {
                  setDepartmentFilter(e.target.value);
                  setPage(1);
                }}
                className="input"
              >
                <option value="">All Departments</option>
                {knownDepartments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {hasActiveFilters && (
            <div className="mt-3 flex items-center justify-end">
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Users Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-16 text-neutral-500">
              <Loader2 className="h-5 w-5 animate-spin mr-2 text-primary-600" aria-hidden="true" />
              Loading users...
            </div>
          ) : users.length === 0 ? (
            <div className="p-12 text-center">
              <UsersIcon className="h-10 w-10 text-neutral-400 mx-auto mb-3" aria-hidden="true" />
              <p className="text-base font-medium text-neutral-900">No users found</p>
              <p className="text-sm text-neutral-500 mt-1">
                {hasActiveFilters
                  ? 'Try adjusting or clearing your search and filters.'
                  : 'Create the first user account to get started.'}
              </p>
              {hasActiveFilters && (
                <Button variant="secondary" size="sm" className="mt-4" onClick={clearFilters}>
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-neutral-50 border-b border-neutral-200">
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        User
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Email
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Employee Code
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Department
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Roles
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Status
                      </th>
                      <th className="px-6 py-3 text-right text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200">
                    {users.map((u) => {
                      const isSelf = u.id === currentUser?.id;
                      return (
                        <tr key={u.id} className="hover:bg-neutral-50/80 transition-colors">
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex items-center gap-3">
                              <div className="h-8 w-8 rounded-full bg-primary-100 flex items-center justify-center flex-shrink-0">
                                <span className="text-sm font-medium text-primary-700">
                                  {u.fullName.charAt(0).toUpperCase()}
                                </span>
                              </div>
                              <div>
                                <p className="text-sm font-medium text-neutral-900">{u.fullName}</p>
                                {u.mustChangePassword && (
                                  <span className="text-xs text-warning-700">
                                    Password reset pending
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-neutral-700">
                            {u.email}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-neutral-600">
                            {u.employeeCode}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-neutral-600">
                            {u.department ? u.department.name : '—'}
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-wrap gap-1 max-w-xs">
                              {u.roles.map((role) => (
                                <Badge key={role} variant="primary">
                                  {formatRoleLabel(role)}
                                </Badge>
                              ))}
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <Badge variant={u.isActive ? 'success' : 'error'}>
                              {u.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDetailsUser(u)}
                                aria-label={`View details for ${u.fullName}`}
                                title="View details"
                              >
                                <Eye className="h-4 w-4" aria-hidden="true" />
                              </Button>

                              {canAssignRoles && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setRolesModalUser(u)}
                                  aria-label={`Manage roles for ${u.fullName}`}
                                  title="Manage roles"
                                >
                                  <Shield className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              )}

                              {canManageUsers && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setFormModal({ mode: 'edit', user: u })}
                                  aria-label={`Edit ${u.fullName}`}
                                  title="Edit user"
                                >
                                  <Edit className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              )}

                              {canManageUsers && !isSelf && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setStatusModalUser(u)}
                                  className={
                                    u.isActive
                                      ? 'text-error-600 hover:bg-error-50'
                                      : 'text-success-700 hover:bg-success-50'
                                  }
                                  aria-label={
                                    u.isActive
                                      ? `Deactivate ${u.fullName}`
                                      : `Activate ${u.fullName}`
                                  }
                                  title={u.isActive ? 'Deactivate user' : 'Activate user'}
                                >
                                  {u.isActive ? (
                                    <UserX className="h-4 w-4" aria-hidden="true" />
                                  ) : (
                                    <UserCheck className="h-4 w-4" aria-hidden="true" />
                                  )}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="px-6 py-4 border-t border-neutral-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3 text-sm text-neutral-500">
                  <span>
                    Showing {startItem} to {endItem} of {total} users
                  </span>
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="rounded-lg border border-neutral-300 bg-white px-2 py-1 text-sm text-neutral-700"
                  >
                    <option value={10}>10 / page</option>
                    <option value={20}>20 / page</option>
                    <option value={50}>50 / page</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Previous
                  </Button>
                  <span className="text-sm text-neutral-600 px-2">
                    Page {page} of {totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
                    aria-label="Next page"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Modals */}
      {formModal && (
        <UserFormModal
          mode={formModal.mode}
          user={formModal.user}
          roles={roles}
          departments={knownDepartments}
          onClose={() => setFormModal(null)}
          onSuccess={(saved, action) => {
            setFormModal(null);
            setSuccessMessage(
              action === 'created'
                ? `User ${saved.fullName} (${saved.email}) was created.`
                : `User ${saved.fullName} was updated.`,
            );
            fetchUsers();
          }}
        />
      )}

      {detailsUser && (
        <UserDetailsModal
          userId={detailsUser.id}
          initialUser={detailsUser}
          canManageUsers={canManageUsers}
          canAssignRoles={canAssignRoles}
          isCurrentUser={detailsUser.id === currentUser?.id}
          onClose={() => setDetailsUser(null)}
          onEdit={(u) => {
            setDetailsUser(null);
            setFormModal({ mode: 'edit', user: u });
          }}
          onManageRoles={(u) => {
            setDetailsUser(null);
            setRolesModalUser(u);
          }}
          onToggleStatus={(u) => {
            setDetailsUser(null);
            setStatusModalUser(u);
          }}
        />
      )}

      {rolesModalUser && (
        <UserRolesModal
          user={rolesModalUser}
          roles={roles}
          isCurrentUser={rolesModalUser.id === currentUser?.id}
          onClose={() => setRolesModalUser(null)}
          onSuccess={(updated) => {
            setRolesModalUser(null);
            setSuccessMessage(`Roles updated for ${updated.fullName}.`);
            fetchUsers();
          }}
        />
      )}

      {statusModalUser && (
        <UserStatusModal
          user={statusModalUser}
          onClose={() => setStatusModalUser(null)}
          onSuccess={(updated) => {
            setStatusModalUser(null);
            setSuccessMessage(
              updated.isActive
                ? `User ${updated.fullName} has been activated.`
                : `User ${updated.fullName} has been deactivated.`,
            );
            fetchUsers();
          }}
        />
      )}
    </div>
  );
}

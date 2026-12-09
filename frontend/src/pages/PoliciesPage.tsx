import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit,
  Eye,
  FileText,
  Loader2,
  Plus,
  Search,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type {
  CategoryOption,
  DepartmentOption,
  ManagedUser,
  PolicySummary,
  PolicyVersionDetail,
  PolicyVersionStatus,
} from '../types/api';
import { Alert } from '../components/ui/Alert';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardContent } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { PolicyDetailsModal } from '../components/policies/PolicyDetailsModal';
import { PolicyFormModal } from '../components/policies/PolicyFormModal';
import { PolicyStatusBadge } from '../components/policies/PolicyStatusBadge';
import { PolicyVersionFormModal } from '../components/policies/PolicyVersionFormModal';
import { SubmitReviewModal } from '../components/policies/SubmitReviewModal';

const VERSION_STATUSES: PolicyVersionStatus[] = [
  'DRAFT',
  'IN_REVIEW',
  'REVISION_REQUIRED',
  'PENDING_APPROVAL',
  'APPROVED',
  'SCHEDULED_PUBLICATION',
  'PUBLISHED',
  'SUPERSEDED',
  'ARCHIVED',
];

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString();
}

export function PoliciesPage() {
  const { user: currentUser, isLoading: authLoading } = useAuth();
  const permissions = currentUser?.permissions ?? [];

  const canReadPolicies =
    permissions.includes('policy:read') || permissions.includes('policy:read_all');
  const canReadAll = permissions.includes('policy:read_all');
  const canCreatePolicy = permissions.includes('policy:create');
  const canEditPolicy = permissions.includes('policy:edit');
  const canReadUsers = permissions.includes('user:read');

  const [policies, setPolicies] = useState<PolicySummary[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [owners, setOwners] = useState<ManagedUser[]>([]);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<PolicyVersionStatus | ''>('');
  const [ownerFilter, setOwnerFilter] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [policyFormModal, setPolicyFormModal] = useState<{
    mode: 'create' | 'edit';
    policy?: PolicySummary;
  } | null>(null);
  const [detailsPolicyId, setDetailsPolicyId] = useState<string | null>(null);
  const [versionFormModal, setVersionFormModal] = useState<{
    mode: 'create' | 'edit';
    policyId: string;
    policyCode: string;
    version?: PolicyVersionDetail;
  } | null>(null);
  const [submitReviewVersion, setSubmitReviewVersion] = useState<PolicyVersionDetail | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchPolicies = useCallback(async () => {
    if (!canReadPolicies) return;
    setIsLoading(true);
    setError(null);
    try {
      const result = await api.listPolicies({
        page,
        pageSize,
        q: debouncedSearch || undefined,
        categoryId: categoryFilter || undefined,
        owningDepartmentId: departmentFilter || undefined,
        status: statusFilter || undefined,
        ownerId: ownerFilter || undefined,
      });
      setPolicies(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load policies');
    } finally {
      setIsLoading(false);
    }
  }, [
    canReadPolicies,
    page,
    pageSize,
    debouncedSearch,
    categoryFilter,
    departmentFilter,
    statusFilter,
    ownerFilter,
  ]);

  useEffect(() => {
    if (!authLoading && canReadPolicies) {
      fetchPolicies();
    }
  }, [authLoading, canReadPolicies, fetchPolicies]);

  useEffect(() => {
    if (!authLoading && canReadPolicies) {
      Promise.all([
        api.listCategories({ isActive: 'true' }).catch(() => []),
        api.listDepartments({ isActive: 'true' }).catch(() => []),
      ]).then(([cats, depts]) => {
        setCategories(cats);
        setDepartments(depts);
      });

      if (canReadUsers) {
        api
          .listUsers({ isActive: 'true', pageSize: 100 })
          .then((res) => setOwners(res.items))
          .catch(() => {});
      }
    }
  }, [authLoading, canReadPolicies, canReadUsers]);

  const hasActiveFilters = useMemo(
    () =>
      Boolean(debouncedSearch || categoryFilter || departmentFilter || statusFilter || ownerFilter),
    [debouncedSearch, categoryFilter, departmentFilter, statusFilter, ownerFilter],
  );

  function clearFilters() {
    setSearchInput('');
    setDebouncedSearch('');
    setCategoryFilter('');
    setDepartmentFilter('');
    setStatusFilter('');
    setOwnerFilter('');
    setPage(1);
  }

  if (!authLoading && !canReadPolicies) {
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        <h1 className="text-2xl font-bold text-neutral-900">Policies</h1>
        <Alert
          variant="warning"
          title="Access Restricted"
          message="You do not have permission to view policies."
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
          <h1 className="text-2xl font-bold text-neutral-900">Policies</h1>
          <p className="text-neutral-500 mt-1">
            Create, review, version, and govern official organizational policies.
          </p>
        </div>
        {canCreatePolicy && (
          <Button variant="primary" onClick={() => setPolicyFormModal({ mode: 'create' })}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create Policy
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
          title="Unable to load policies"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 relative">
              <Search
                className="h-4 w-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                aria-label="Search policies"
                placeholder="Search by policy title or code..."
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
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="input"
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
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
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as PolicyVersionStatus | '');
                  setPage(1);
                }}
                className="input"
              >
                <option value="">All Statuses</option>
                {VERSION_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </div>

            {canReadUsers && (
              <div>
                <select
                  aria-label="Filter by owner"
                  value={ownerFilter}
                  onChange={(e) => {
                    setOwnerFilter(e.target.value);
                    setPage(1);
                  }}
                  className="input"
                >
                  <option value="">All Owners</option>
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {hasActiveFilters && (
            <div className="mt-3 flex justify-end">
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Policies Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-16 text-neutral-500">
              <Loader2 className="h-5 w-5 animate-spin mr-2 text-primary-600" aria-hidden="true" />
              Loading policies...
            </div>
          ) : policies.length === 0 ? (
            <div className="p-12 text-center">
              <FileText className="h-10 w-10 text-neutral-400 mx-auto mb-3" aria-hidden="true" />
              <p className="text-base font-medium text-neutral-900">No policies found</p>
              <p className="text-sm text-neutral-500 mt-1">
                {hasActiveFilters
                  ? 'Try adjusting or clearing your search and filters.'
                  : 'Create the first organizational policy to get started.'}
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
                        Policy
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Category
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Owner
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Department
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Status
                      </th>
                      <th className="px-6 py-3 text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Dates
                      </th>
                      <th className="px-6 py-3 text-right text-xs font-medium text-neutral-500 uppercase tracking-wider">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200">
                    {policies.map((p) => {
                      const latestVersion = p.versions[0];
                      const canEditRow =
                        !p.isArchived &&
                        canEditPolicy &&
                        (canReadAll || p.ownerId === currentUser?.id);

                      return (
                        <tr key={p.id} className="hover:bg-neutral-50/80 transition-colors">
                          <td className="px-6 py-4">
                            <div>
                              <p className="text-sm font-medium text-neutral-900">{p.title}</p>
                              <p className="text-xs text-neutral-500">
                                {p.policyCode}
                                {latestVersion ? ` • v${latestVersion.versionLabel}` : ''}
                              </p>
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-neutral-700">
                            {p.category.name}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-neutral-700">
                            {p.owner.fullName}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-neutral-600">
                            {p.owningDepartment.name}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {latestVersion ? (
                                <PolicyStatusBadge status={latestVersion.status} />
                              ) : (
                                <Badge variant="neutral">No Version</Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-xs text-neutral-600">
                            <div>Updated: {formatDate(p.updatedAt)}</div>
                            <div>Next Review: {formatDate(p.nextReviewDate)}</div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDetailsPolicyId(p.id)}
                                aria-label={`View details for ${p.title}`}
                                title="View details & workflow"
                              >
                                <Eye className="h-4 w-4" aria-hidden="true" />
                              </Button>
                              {canEditRow && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setPolicyFormModal({ mode: 'edit', policy: p })}
                                  aria-label={`Edit ${p.title}`}
                                  title="Edit policy metadata"
                                >
                                  <Edit className="h-4 w-4" aria-hidden="true" />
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
                    Showing {startItem} to {endItem} of {total} policies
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
      {policyFormModal && (
        <PolicyFormModal
          mode={policyFormModal.mode}
          policy={policyFormModal.policy}
          categories={categories}
          departments={departments}
          onClose={() => setPolicyFormModal(null)}
          onSuccess={(saved, action) => {
            setPolicyFormModal(null);
            setSuccessMessage(
              action === 'created'
                ? `Policy ${saved.policyCode} (${saved.title}) was created with v1.0 Draft.`
                : `Policy ${saved.policyCode} metadata was updated.`,
            );
            fetchPolicies();
          }}
        />
      )}

      {detailsPolicyId && currentUser && (
        <PolicyDetailsModal
          policyId={detailsPolicyId}
          currentUserId={currentUser.id}
          permissions={permissions}
          onClose={() => setDetailsPolicyId(null)}
          onEditMetadata={(pol) => {
            setDetailsPolicyId(null);
            setPolicyFormModal({ mode: 'edit', policy: pol });
          }}
          onCreateVersion={(pol, latest) => {
            setDetailsPolicyId(null);
            setVersionFormModal({
              mode: 'create',
              policyId: pol.id,
              policyCode: pol.policyCode,
              version: latest,
            });
          }}
          onEditVersion={(pol, ver) => {
            setDetailsPolicyId(null);
            setVersionFormModal({
              mode: 'edit',
              policyId: pol.id,
              policyCode: pol.policyCode,
              version: ver,
            });
          }}
          onSubmitForReview={(ver) => {
            setDetailsPolicyId(null);
            setSubmitReviewVersion(ver);
          }}
          onPolicyMutated={(msg) => {
            setSuccessMessage(msg);
            fetchPolicies();
          }}
        />
      )}

      {versionFormModal && (
        <PolicyVersionFormModal
          mode={versionFormModal.mode}
          policyId={versionFormModal.policyId}
          policyCode={versionFormModal.policyCode}
          version={versionFormModal.version}
          onClose={() => setVersionFormModal(null)}
          onSuccess={(saved, action) => {
            setVersionFormModal(null);
            setSuccessMessage(
              action === 'created'
                ? `Created draft version v${saved.versionLabel}.`
                : `Updated draft version v${saved.versionLabel}.`,
            );
            fetchPolicies();
          }}
        />
      )}

      {submitReviewVersion && (
        <SubmitReviewModal
          version={submitReviewVersion}
          canReadUsers={canReadUsers}
          onClose={() => setSubmitReviewVersion(null)}
          onSuccess={(updated) => {
            setSubmitReviewVersion(null);
            setSuccessMessage(
              `Version ${updated.versionLabel} submitted for review (Round ${updated.reviewRound}).`,
            );
            fetchPolicies();
          }}
        />
      )}
    </div>
  );
}

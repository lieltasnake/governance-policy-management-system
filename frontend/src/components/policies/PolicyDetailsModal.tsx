import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle,
  Edit,
  FileText,
  History,
  Loader2,
  Plus,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import type { PolicySummary, PolicyVersionDetail, PolicyVersionStatus } from '../../types/api';
import { api } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { PolicyStatusBadge } from './PolicyStatusBadge';

const IN_FLIGHT_STATUSES = new Set<PolicyVersionStatus>([
  'DRAFT',
  'IN_REVIEW',
  'REVISION_REQUIRED',
  'PENDING_APPROVAL',
  'APPROVED',
  'SCHEDULED_PUBLICATION',
]);

interface PolicyDetailsModalProps {
  policyId: string;
  currentUserId: string;
  permissions: string[];
  onClose: () => void;
  onEditMetadata: (policy: PolicySummary) => void;
  onCreateVersion: (policy: PolicySummary, latestVersion?: PolicyVersionDetail) => void;
  onEditVersion: (policy: PolicySummary, version: PolicyVersionDetail) => void;
  onSubmitForReview: (version: PolicyVersionDetail) => void;
  onPolicyMutated: (message: string) => void;
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString();
}

export function PolicyDetailsModal({
  policyId,
  currentUserId,
  permissions,
  onClose,
  onEditMetadata,
  onCreateVersion,
  onEditVersion,
  onSubmitForReview,
  onPolicyMutated,
}: PolicyDetailsModalProps) {
  const [policy, setPolicy] = useState<PolicySummary | null>(null);
  const [versions, setVersions] = useState<PolicyVersionDetail[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [decisionComments, setDecisionComments] = useState('');
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);

  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');
  const [isArchiving, setIsArchiving] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [pol, vers] = await Promise.all([
        api.getPolicy(policyId),
        api.listPolicyVersions(policyId),
      ]);
      setPolicy(pol);
      setVersions(vers);
      setSelectedVersionId((prev) =>
        prev && vers.some((v) => v.id === prev) ? prev : (vers[0]?.id ?? null),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load policy details');
    } finally {
      setIsLoading(false);
    }
  }, [policyId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedVersion = versions.find((v) => v.id === selectedVersionId) ?? versions[0] ?? null;

  const canReadAll = permissions.includes('policy:read_all');
  const isOwner = policy?.ownerId === currentUserId;
  const canEditPolicy = Boolean(
    policy && !policy.isArchived && permissions.includes('policy:edit') && (canReadAll || isOwner),
  );
  const hasInFlightVersion = versions.some((v) => IN_FLIGHT_STATUSES.has(v.status));
  const canCreateVersion = Boolean(
    policy &&
      !policy.isArchived &&
      permissions.includes('policy:create') &&
      (canReadAll || isOwner) &&
      !hasInFlightVersion,
  );
  const canEditSelectedVersion = Boolean(
    canEditPolicy &&
      selectedVersion &&
      (selectedVersion.status === 'DRAFT' || selectedVersion.status === 'REVISION_REQUIRED'),
  );
  const canSubmitReview = Boolean(
    policy &&
      !policy.isArchived &&
      permissions.includes('policy:submit_review') &&
      (canReadAll || isOwner) &&
      selectedVersion &&
      (selectedVersion.status === 'DRAFT' || selectedVersion.status === 'REVISION_REQUIRED'),
  );
  const canArchivePolicy = Boolean(
    policy && !policy.isArchived && permissions.includes('policy:archive'),
  );

  const myActiveReview =
    permissions.includes('policy:review') &&
    selectedVersion?.status === 'IN_REVIEW' &&
    selectedVersion.reviews.find(
      (r) =>
        r.reviewerId === currentUserId &&
        r.roundNumber === selectedVersion.reviewRound &&
        r.assignmentStatus === 'ACTIVE' &&
        r.decision === 'PENDING',
    );

  const myActiveApproval =
    permissions.includes('policy:approve') &&
    selectedVersion?.status === 'PENDING_APPROVAL' &&
    selectedVersion.approvals.find(
      (a) =>
        a.approverId === currentUserId &&
        a.roundNumber === selectedVersion.reviewRound &&
        a.assignmentStatus === 'ACTIVE' &&
        a.decision === 'PENDING',
    );

  async function handleReviewDecision(decision: 'APPROVED' | 'CHANGES_REQUESTED') {
    if (!selectedVersion) return;
    setActionError(null);
    if (decision === 'CHANGES_REQUESTED' && !decisionComments.trim()) {
      setActionError('Comments are required when requesting changes.');
      return;
    }
    setIsSubmittingDecision(true);
    try {
      await api.submitReviewDecision(selectedVersion.id, {
        decision,
        comments: decisionComments.trim() || undefined,
      });
      setDecisionComments('');
      await loadData();
      onPolicyMutated(`Review decision (${decision}) submitted for ${selectedVersion.versionLabel}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to submit review decision');
    } finally {
      setIsSubmittingDecision(false);
    }
  }

  async function handleApprovalDecision(decision: 'APPROVED' | 'REJECTED') {
    if (!selectedVersion) return;
    setActionError(null);
    if (decision === 'REJECTED' && !decisionComments.trim()) {
      setActionError('Comments are required when rejecting a policy version.');
      return;
    }
    setIsSubmittingDecision(true);
    try {
      await api.submitApprovalDecision(selectedVersion.id, {
        decision,
        comments: decisionComments.trim() || undefined,
      });
      setDecisionComments('');
      await loadData();
      onPolicyMutated(`Approval decision (${decision}) submitted for ${selectedVersion.versionLabel}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to submit approval decision');
    } finally {
      setIsSubmittingDecision(false);
    }
  }

  async function handleArchive() {
    if (!policy) return;
    setActionError(null);
    if (archiveReason.trim().length < 3) {
      setActionError('Archive reason must be at least 3 characters.');
      return;
    }
    setIsArchiving(true);
    try {
      await api.archivePolicy(policy.id, { reason: archiveReason.trim() });
      setShowArchiveConfirm(false);
      setArchiveReason('');
      onPolicyMutated(`Policy ${policy.policyCode} has been archived.`);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to archive policy');
    } finally {
      setIsArchiving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="policy-details-modal-title"
    >
      <div className="w-full max-w-4xl rounded-xl border border-neutral-200 bg-white shadow-elevated max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary-600" aria-hidden="true" />
            <div>
              <h2 id="policy-details-modal-title" className="text-lg font-semibold text-neutral-900">
                {policy ? `${policy.policyCode} — ${policy.title}` : 'Policy Details'}
              </h2>
              {policy && (
                <p className="text-xs text-neutral-500">
                  {policy.category.name} • {policy.owningDepartment.name} • Owner: {policy.owner.fullName}
                </p>
              )}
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

        <div className="px-6 py-5 space-y-6">
          {isLoading && (
            <div className="flex items-center justify-center py-12 text-neutral-500">
              <Loader2 className="h-5 w-5 animate-spin mr-2 text-primary-600" aria-hidden="true" />
              Loading policy details...
            </div>
          )}

          {error && <Alert variant="error" message={error} />}
          {actionError && (
            <Alert variant="error" message={actionError} onDismiss={() => setActionError(null)} />
          )}

          {!isLoading && policy && (
            <>
              {/* Metadata Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-lg bg-neutral-50 border border-neutral-200 text-sm">
                <div>
                  <span className="text-neutral-500 block text-xs">Visibility</span>
                  <span className="font-medium text-neutral-900">
                    {policy.visibility === 'PUBLIC_INTERNAL' ? 'Public Internal' : 'Restricted Dept'}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-500 block text-xs">Review Cycle</span>
                  <span className="font-medium text-neutral-900">
                    Every {policy.reviewFrequencyMonths} months
                  </span>
                </div>
                <div>
                  <span className="text-neutral-500 block text-xs">Next Review Date</span>
                  <span className="font-medium text-neutral-900">
                    {formatDate(policy.nextReviewDate)}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-500 block text-xs">Archive Status</span>
                  <Badge variant={policy.isArchived ? 'error' : 'success'}>
                    {policy.isArchived ? 'Archived' : 'Active'}
                  </Badge>
                </div>
              </div>

              {/* Version History Selector */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-semibold text-neutral-900 flex items-center gap-1.5">
                    <History className="h-4 w-4 text-neutral-500" aria-hidden="true" />
                    Version History ({versions.length})
                  </h3>
                  {canCreateVersion && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onCreateVersion(policy, versions[0])}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      New Draft Version
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {versions.map((v) => {
                    const active = v.id === selectedVersion?.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVersionId(v.id)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors ${
                          active
                            ? 'border-primary-500 bg-primary-50 text-primary-800 font-medium'
                            : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50'
                        }`}
                      >
                        <span>v{v.versionLabel}</span>
                        <PolicyStatusBadge status={v.status} />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Version Content */}
              {selectedVersion && (
                <div className="space-y-4 border border-neutral-200 rounded-xl p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-neutral-200">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-base font-semibold text-neutral-900">
                          Version {selectedVersion.versionLabel}: {selectedVersion.title}
                        </h4>
                        <PolicyStatusBadge status={selectedVersion.status} />
                      </div>
                      <p className="text-xs text-neutral-500 mt-1">
                        Effective: {formatDate(selectedVersion.effectiveDate)} • Ack Due:{' '}
                        {selectedVersion.acknowledgmentDueDays} days • Review Round:{' '}
                        {selectedVersion.reviewRound}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {canEditSelectedVersion && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onEditVersion(policy, selectedVersion)}
                        >
                          <Edit className="h-4 w-4" aria-hidden="true" />
                          Edit Draft
                        </Button>
                      )}
                      {canSubmitReview && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => onSubmitForReview(selectedVersion)}
                        >
                          <Send className="h-4 w-4" aria-hidden="true" />
                          Submit for Review
                        </Button>
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider">
                      Summary
                    </p>
                    <p className="mt-1 text-sm text-neutral-800 whitespace-pre-wrap">
                      {selectedVersion.summary}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider">
                      Content
                    </p>
                    <div className="mt-1 p-3 rounded-lg bg-neutral-50 border border-neutral-200 text-sm text-neutral-800 whitespace-pre-wrap max-h-56 overflow-y-auto">
                      {selectedVersion.content}
                    </div>
                  </div>

                  {/* Assigned Reviews & Approvals */}
                  {(selectedVersion.reviews.length > 0 || selectedVersion.approvals.length > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                      <div>
                        <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider mb-2">
                          Review History
                        </p>
                        <div className="space-y-2">
                          {selectedVersion.reviews.map((r) => (
                            <div
                              key={r.id}
                              className="p-2.5 rounded-lg border border-neutral-200 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-medium text-neutral-900">
                                  R{r.roundNumber}: {r.reviewer.fullName}
                                </span>
                                <Badge
                                  variant={
                                    r.decision === 'APPROVED'
                                      ? 'success'
                                      : r.decision === 'CHANGES_REQUESTED'
                                        ? 'warning'
                                        : 'neutral'
                                  }
                                >
                                  {r.assignmentStatus === 'ACTIVE'
                                    ? r.decision
                                    : `${r.assignmentStatus} (${r.decision})`}
                                </Badge>
                              </div>
                              {r.comments && <p className="text-neutral-600">{r.comments}</p>}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider mb-2">
                          Approval History
                        </p>
                        <div className="space-y-2">
                          {selectedVersion.approvals.map((a) => (
                            <div
                              key={a.id}
                              className="p-2.5 rounded-lg border border-neutral-200 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-medium text-neutral-900">
                                  R{a.roundNumber}: {a.approver.fullName}
                                </span>
                                <Badge
                                  variant={
                                    a.decision === 'APPROVED'
                                      ? 'success'
                                      : a.decision === 'REJECTED'
                                        ? 'error'
                                        : 'neutral'
                                  }
                                >
                                  {a.assignmentStatus === 'ACTIVE'
                                    ? a.decision
                                    : `${a.assignmentStatus} (${a.decision})`}
                                </Badge>
                              </div>
                              {a.comments && <p className="text-neutral-600">{a.comments}</p>}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Inline Review / Approval Action Box for Assigned Actor */}
                  {(myActiveReview || myActiveApproval) && (
                    <div className="p-4 rounded-lg bg-primary-50/70 border border-primary-200 space-y-3">
                      <p className="text-sm font-semibold text-primary-900">
                        {myActiveReview
                          ? 'Your Review Decision is Required'
                          : 'Your Approval Decision is Required'}
                      </p>
                      <textarea
                        rows={2}
                        className="input bg-white"
                        placeholder="Enter review/approval comments (required when requesting changes or rejecting)..."
                        value={decisionComments}
                        onChange={(e) => setDecisionComments(e.target.value)}
                      />
                      <div className="flex flex-wrap gap-2">
                        {myActiveReview ? (
                          <>
                            <Button
                              variant="primary"
                              size="sm"
                              loading={isSubmittingDecision}
                              onClick={() => handleReviewDecision('APPROVED')}
                            >
                              <CheckCircle className="h-4 w-4" aria-hidden="true" />
                              Approve Review
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              loading={isSubmittingDecision}
                              onClick={() => handleReviewDecision('CHANGES_REQUESTED')}
                            >
                              <XCircle className="h-4 w-4" aria-hidden="true" />
                              Request Changes
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              variant="primary"
                              size="sm"
                              loading={isSubmittingDecision}
                              onClick={() => handleApprovalDecision('APPROVED')}
                            >
                              <CheckCircle className="h-4 w-4" aria-hidden="true" />
                              Approve Version
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              loading={isSubmittingDecision}
                              onClick={() => handleApprovalDecision('REJECTED')}
                            >
                              <XCircle className="h-4 w-4" aria-hidden="true" />
                              Reject Version
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Archive Confirmation */}
              {showArchiveConfirm && (
                <div className="p-4 rounded-lg bg-error-50 border border-error-200 space-y-3">
                  <p className="text-sm font-semibold text-error-900">
                    Confirm Policy Archival ({policy.policyCode})
                  </p>
                  <p className="text-xs text-error-800">
                    Archiving retires this policy and cancels any pending review or approval tasks.
                  </p>
                  <textarea
                    rows={2}
                    className="input bg-white"
                    placeholder="Enter mandatory archive reason (min 3 characters)..."
                    value={archiveReason}
                    onChange={(e) => setArchiveReason(e.target.value)}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowArchiveConfirm(false)}
                      disabled={isArchiving}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      loading={isArchiving}
                      onClick={handleArchive}
                    >
                      Confirm Archive
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap justify-between gap-2 px-6 py-4 border-t border-neutral-200 bg-neutral-50/50 rounded-b-xl">
          <div className="flex gap-2">
            {policy && canEditPolicy && (
              <Button variant="secondary" size="sm" onClick={() => onEditMetadata(policy)}>
                <Edit className="h-4 w-4" aria-hidden="true" />
                Edit Metadata
              </Button>
            )}
            {policy && canArchivePolicy && !showArchiveConfirm && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => setShowArchiveConfirm(true)}
              >
                <Archive className="h-4 w-4" aria-hidden="true" />
                Archive Policy
              </Button>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

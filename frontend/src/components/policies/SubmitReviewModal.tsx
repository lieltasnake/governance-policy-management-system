import { useEffect, useState } from 'react';
import { Send, X } from 'lucide-react';
import type { ManagedUser, PolicyVersionDetail } from '../../types/api';
import { api } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Input, Label } from '../ui/Input';

interface SubmitReviewModalProps {
  version: PolicyVersionDetail;
  canReadUsers: boolean;
  onClose: () => void;
  onSuccess: (updated: PolicyVersionDetail) => void;
}

export function SubmitReviewModal({
  version,
  canReadUsers,
  onClose,
  onSuccess,
}: SubmitReviewModalProps) {
  const [reviewers, setReviewers] = useState<ManagedUser[]>([]);
  const [approvers, setApprovers] = useState<ManagedUser[]>([]);
  const [selectedReviewerIds, setSelectedReviewerIds] = useState<string[]>([]);
  const [selectedApproverIds, setSelectedApproverIds] = useState<string[]>([]);
  const [manualReviewerIds, setManualReviewerIds] = useState('');
  const [manualApproverIds, setManualApproverIds] = useState('');
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const excludedIds = new Set([version.policy.ownerId, version.createdBy]);

  useEffect(() => {
    if (!canReadUsers) return;
    let active = true;
    setIsLoadingUsers(true);

    Promise.all([
      api.listUsers({ isActive: 'true', role: 'REVIEWER', pageSize: 100 }),
      api.listUsers({ isActive: 'true', role: 'APPROVER', pageSize: 100 }),
    ])
      .then(([revRes, appRes]) => {
        if (!active) return;
        setReviewers(revRes.items.filter((u) => !excludedIds.has(u.id)));
        setApprovers(appRes.items.filter((u) => !excludedIds.has(u.id)));
      })
      .catch(() => {
        // Fallback to manual UUID input if user listing is unavailable
      })
      .finally(() => {
        if (active) setIsLoadingUsers(false);
      });

    return () => {
      active = false;
    };
  }, [canReadUsers, version.policy.ownerId, version.createdBy]);

  function toggleSelection(id: string, list: string[], setter: (next: string[]) => void) {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  async function handleSubmit() {
    setError(null);

    const reviewerIds = canReadUsers
      ? selectedReviewerIds
      : manualReviewerIds
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    const approverIds = canReadUsers
      ? selectedApproverIds
      : manualApproverIds
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    if (reviewerIds.length === 0) {
      setError('Select at least one Reviewer.');
      return;
    }
    if (approverIds.length === 0) {
      setError('Select at least one Approver.');
      return;
    }

    const approverSet = new Set(approverIds);
    if (reviewerIds.some((id) => approverSet.has(id))) {
      setError('The same user cannot be both a Reviewer and an Approver on this version.');
      return;
    }

    setIsSubmitting(true);
    try {
      const updated = await api.submitVersionForReview(version.id, {
        reviewerIds,
        approverIds,
      });
      onSuccess(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit version for review');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submit-review-modal-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-neutral-200 bg-white shadow-elevated max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <div className="flex items-center gap-2">
            <Send className="h-5 w-5 text-primary-600" aria-hidden="true" />
            <div>
              <h2 id="submit-review-modal-title" className="text-lg font-semibold text-neutral-900">
                Submit for Review
              </h2>
              <p className="text-xs text-neutral-500">
                {version.policy.policyCode} — Version {version.versionLabel}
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

          <Alert
            variant="info"
            message="Once submitted, this version is locked for editing until review completes or revisions are requested. Reviewers and Approvers must be disjoint and cannot include the policy owner."
          />

          {canReadUsers ? (
            isLoadingUsers ? (
              <p className="text-sm text-neutral-500 py-4 text-center">
                Loading eligible reviewers and approvers...
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label required>Reviewers (Round {version.reviewRound + 1})</Label>
                  <div className="mt-2 space-y-2 rounded-lg border border-neutral-200 p-3 max-h-48 overflow-y-auto">
                    {reviewers.length === 0 ? (
                      <p className="text-xs text-neutral-500">No eligible reviewers found.</p>
                    ) : (
                      reviewers.map((u) => (
                        <label key={u.id} className="flex items-start gap-2 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedReviewerIds.includes(u.id)}
                            onChange={() =>
                              toggleSelection(u.id, selectedReviewerIds, setSelectedReviewerIds)
                            }
                            className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-primary-600"
                          />
                          <span>
                            <span className="font-medium text-neutral-900">{u.fullName}</span>
                            <span className="block text-xs text-neutral-500">{u.email}</span>
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <Label required>Approvers (Queued)</Label>
                  <div className="mt-2 space-y-2 rounded-lg border border-neutral-200 p-3 max-h-48 overflow-y-auto">
                    {approvers.length === 0 ? (
                      <p className="text-xs text-neutral-500">No eligible approvers found.</p>
                    ) : (
                      approvers.map((u) => (
                        <label key={u.id} className="flex items-start gap-2 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedApproverIds.includes(u.id)}
                            onChange={() =>
                              toggleSelection(u.id, selectedApproverIds, setSelectedApproverIds)
                            }
                            className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-primary-600"
                          />
                          <span>
                            <span className="font-medium text-neutral-900">{u.fullName}</span>
                            <span className="block text-xs text-neutral-500">{u.email}</span>
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-4">
              <Input
                label="Reviewer User IDs (comma-separated UUIDs)"
                placeholder="uuid-1, uuid-2"
                value={manualReviewerIds}
                onChange={(e) => setManualReviewerIds(e.target.value)}
              />
              <Input
                label="Approver User IDs (comma-separated UUIDs)"
                placeholder="uuid-3"
                value={manualApproverIds}
                onChange={(e) => setManualApproverIds(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3 px-6 py-4 border-t border-neutral-200 bg-neutral-50/50 rounded-b-xl">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="button" variant="primary" loading={isSubmitting} onClick={handleSubmit}>
            Confirm & Submit for Review
          </Button>
        </div>
      </div>
    </div>
  );
}

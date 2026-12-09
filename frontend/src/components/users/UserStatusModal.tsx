import { useState } from 'react';
import { AlertTriangle, CheckCircle, X } from 'lucide-react';
import type { ManagedUser } from '../../types/api';
import { api } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';

interface UserStatusModalProps {
  user: ManagedUser;
  onClose: () => void;
  onSuccess: (updatedUser: ManagedUser) => void;
}

export function UserStatusModal({ user, onClose, onSuccess }: UserStatusModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nextActive = !user.isActive;

  async function handleConfirm() {
    setError(null);
    setIsSubmitting(true);
    try {
      const updated = await api.updateUser(user.id, { isActive: nextActive });
      onSuccess(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user status');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-status-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white shadow-elevated">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <div className="flex items-center gap-2">
            {nextActive ? (
              <CheckCircle className="h-5 w-5 text-success-600" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-error-600" aria-hidden="true" />
            )}
            <h2 id="user-status-modal-title" className="text-lg font-semibold text-neutral-900">
              {nextActive ? 'Activate User' : 'Deactivate User'}
            </h2>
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

        <div className="px-6 py-4 space-y-3">
          {error && <Alert variant="error" message={error} onDismiss={() => setError(null)} />}
          <p className="text-sm text-neutral-700">
            {nextActive ? (
              <>
                Are you sure you want to activate <strong>{user.fullName}</strong> ({user.email})?
                They will be able to sign in again and will be enrolled into active published policies.
              </>
            ) : (
              <>
                Are you sure you want to deactivate <strong>{user.fullName}</strong> ({user.email})?
                All active sessions will be revoked immediately and any pending review or approval
                assignments will be cancelled.
              </>
            )}
          </p>
        </div>

        <div className="flex justify-end gap-3 px-6 py-4 border-t border-neutral-200 bg-neutral-50/50 rounded-b-xl">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={nextActive ? 'primary' : 'danger'}
            loading={isSubmitting}
            onClick={handleConfirm}
          >
            {nextActive ? 'Confirm Activate' : 'Confirm Deactivate'}
          </Button>
        </div>
      </div>
    </div>
  );
}

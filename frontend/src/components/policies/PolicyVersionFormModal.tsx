import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { X } from 'lucide-react';
import type { PolicyVersionDetail } from '../../types/api';
import { api } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Input, Label } from '../ui/Input';

const versionFormSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(255),
  summary: z.string().trim().min(1, 'Summary is required').max(5000),
  content: z.string().trim().min(1, 'Content is required').max(200000),
  acknowledgmentDueDays: z.number().int().min(1).max(365),
  changeNotes: z.string().trim().max(2000).optional(),
});

type VersionFormValues = z.infer<typeof versionFormSchema>;

interface PolicyVersionFormModalProps {
  mode: 'create' | 'edit';
  policyId: string;
  policyCode: string;
  version?: PolicyVersionDetail | null;
  onClose: () => void;
  onSuccess: (version: PolicyVersionDetail, action: 'created' | 'updated') => void;
}

export function PolicyVersionFormModal({
  mode,
  policyId,
  policyCode,
  version,
  onClose,
  onSuccess,
}: PolicyVersionFormModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<VersionFormValues>({
    resolver: zodResolver(versionFormSchema),
    defaultValues: {
      title: version?.title ?? '',
      summary: version?.summary ?? '',
      content: version?.content ?? '',
      acknowledgmentDueDays: version?.acknowledgmentDueDays ?? 30,
      changeNotes: version?.changeNotes ?? '',
    },
  });

  useEffect(() => {
    if (version) {
      reset({
        title: version.title,
        summary: version.summary,
        content: version.content,
        acknowledgmentDueDays: version.acknowledgmentDueDays,
        changeNotes: version.changeNotes ?? '',
      });
    }
  }, [version, reset]);

  async function onSubmit(values: VersionFormValues) {
    setSubmitError(null);
    try {
      if (mode === 'create') {
        const created = await api.createPolicyVersion(policyId, {
          ...values,
          changeNotes: values.changeNotes?.trim() ? values.changeNotes.trim() : undefined,
        });
        onSuccess(created, 'created');
      } else if (version) {
        const updated = await api.updatePolicyVersion(version.id, {
          ...values,
          changeNotes: values.changeNotes?.trim() ? values.changeNotes.trim() : null,
        });
        onSuccess(updated, 'updated');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save policy version');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="version-form-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-neutral-200 bg-white shadow-elevated max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <div>
            <h2 id="version-form-modal-title" className="text-lg font-semibold text-neutral-900">
              {mode === 'create'
                ? `Create New Draft Version (${policyCode})`
                : `Edit Version ${version?.versionLabel ?? ''} (${policyCode})`}
            </h2>
            <p className="text-sm text-neutral-500 mt-0.5">
              {mode === 'create'
                ? 'Creates a new editable DRAFT version without disrupting the currently published version.'
                : 'Only DRAFT and REVISION_REQUIRED versions can be edited.'}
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

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <Input
                  label="Version Title"
                  error={errors.title?.message}
                  {...register('title')}
                />
              </div>
              <Input
                label="Ack Due Days"
                type="number"
                min={1}
                max={365}
                error={errors.acknowledgmentDueDays?.message}
                {...register('acknowledgmentDueDays', { valueAsNumber: true })}
              />
            </div>

            <div>
              <Label htmlFor="ver-summary" required>
                Summary
              </Label>
              <textarea
                id="ver-summary"
                rows={2}
                className="input"
                {...register('summary')}
              />
              {errors.summary?.message && (
                <p className="mt-1.5 text-sm text-error-600" role="alert">
                  {errors.summary.message}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="ver-content" required>
                Policy Content
              </Label>
              <textarea
                id="ver-content"
                rows={6}
                className="input"
                {...register('content')}
              />
              {errors.content?.message && (
                <p className="mt-1.5 text-sm text-error-600" role="alert">
                  {errors.content.message}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="ver-changeNotes">Change Notes (Optional)</Label>
              <textarea
                id="ver-changeNotes"
                rows={2}
                className="input"
                placeholder="Describe what changed in this version..."
                {...register('changeNotes')}
              />
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-neutral-200">
              <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={isSubmitting}>
                {mode === 'create' ? 'Create Draft Version' : 'Save Draft'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

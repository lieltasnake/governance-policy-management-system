import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { X } from 'lucide-react';
import type { CategoryOption, DepartmentOption, PolicySummary } from '../../types/api';
import { api } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Input, Label } from '../ui/Input';

const createPolicySchema = z.object({
  policyCode: z.string().trim().min(1, 'Policy code is required').max(64),
  title: z.string().trim().min(1, 'Title is required').max(255),
  categoryId: z.string().uuid('Category is required'),
  owningDepartmentId: z.string().uuid('Owning department is required'),
  visibility: z.enum(['PUBLIC_INTERNAL', 'RESTRICTED_DEPARTMENT']),
  reviewFrequencyMonths: z.number().int().min(1).max(120),
  acknowledgmentDueDays: z.number().int().min(1).max(365),
  summary: z.string().trim().min(1, 'Summary is required').max(5000),
  content: z.string().trim().min(1, 'Policy content is required').max(200000),
  changeNotes: z.string().trim().max(2000).optional(),
});

const editPolicySchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(255),
  categoryId: z.string().uuid('Category is required'),
  owningDepartmentId: z.string().uuid('Owning department is required'),
  visibility: z.enum(['PUBLIC_INTERNAL', 'RESTRICTED_DEPARTMENT']),
  reviewFrequencyMonths: z.number().int().min(1).max(120),
});

type CreatePolicyValues = z.infer<typeof createPolicySchema>;
type EditPolicyValues = z.infer<typeof editPolicySchema>;

interface PolicyFormModalProps {
  mode: 'create' | 'edit';
  policy?: PolicySummary | null;
  categories: CategoryOption[];
  departments: DepartmentOption[];
  onClose: () => void;
  onSuccess: (policy: PolicySummary, action: 'created' | 'updated') => void;
}

export function PolicyFormModal({
  mode,
  policy,
  categories,
  departments,
  onClose,
  onSuccess,
}: PolicyFormModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const createForm = useForm<CreatePolicyValues>({
    resolver: zodResolver(createPolicySchema),
    defaultValues: {
      policyCode: '',
      title: '',
      categoryId: categories[0]?.id ?? '',
      owningDepartmentId: departments[0]?.id ?? '',
      visibility: 'PUBLIC_INTERNAL',
      reviewFrequencyMonths: 12,
      acknowledgmentDueDays: 30,
      summary: '',
      content: '',
      changeNotes: '',
    },
  });

  const editForm = useForm<EditPolicyValues>({
    resolver: zodResolver(editPolicySchema),
    defaultValues: {
      title: policy?.title ?? '',
      categoryId: policy?.categoryId ?? '',
      owningDepartmentId: policy?.owningDepartmentId ?? '',
      visibility: policy?.visibility ?? 'PUBLIC_INTERNAL',
      reviewFrequencyMonths: policy?.reviewFrequencyMonths ?? 12,
    },
  });

  useEffect(() => {
    if (mode === 'edit' && policy) {
      editForm.reset({
        title: policy.title,
        categoryId: policy.categoryId,
        owningDepartmentId: policy.owningDepartmentId,
        visibility: policy.visibility,
        reviewFrequencyMonths: policy.reviewFrequencyMonths,
      });
    }
  }, [mode, policy, editForm]);

  async function handleCreate(values: CreatePolicyValues) {
    setSubmitError(null);
    try {
      const created = await api.createPolicy({
        ...values,
        changeNotes: values.changeNotes?.trim() ? values.changeNotes.trim() : undefined,
      });
      onSuccess(created, 'created');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to create policy');
    }
  }

  async function handleEdit(values: EditPolicyValues) {
    if (!policy) return;
    setSubmitError(null);
    try {
      const updated = await api.updatePolicy(policy.id, values);
      onSuccess(updated, 'updated');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to update policy');
    }
  }

  const isSubmitting =
    mode === 'create' ? createForm.formState.isSubmitting : editForm.formState.isSubmitting;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="policy-form-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-neutral-200 bg-white shadow-elevated max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
          <div>
            <h2 id="policy-form-modal-title" className="text-lg font-semibold text-neutral-900">
              {mode === 'create' ? 'Create Policy' : 'Edit Policy Metadata'}
            </h2>
            <p className="text-sm text-neutral-500 mt-0.5">
              {mode === 'create'
                ? 'Creates a new policy with an initial v1.0 Draft.'
                : `Update governance metadata for ${policy?.policyCode}.`}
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
            <form onSubmit={createForm.handleSubmit(handleCreate)} className="space-y-4" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Policy Code"
                  placeholder="POL-SEC-001"
                  error={createForm.formState.errors.policyCode?.message}
                  {...createForm.register('policyCode')}
                />
                <Input
                  label="Policy Title"
                  placeholder="Information Security Policy"
                  error={createForm.formState.errors.title?.message}
                  {...createForm.register('title')}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="create-categoryId" required>
                    Category
                  </Label>
                  <select
                    id="create-categoryId"
                    className="input"
                    {...createForm.register('categoryId')}
                  >
                    <option value="">Select category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                  {createForm.formState.errors.categoryId?.message && (
                    <p className="mt-1.5 text-sm text-error-600" role="alert">
                      {createForm.formState.errors.categoryId.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="create-owningDepartmentId" required>
                    Owning Department
                  </Label>
                  <select
                    id="create-owningDepartmentId"
                    className="input"
                    {...createForm.register('owningDepartmentId')}
                  >
                    <option value="">Select department</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.code})
                      </option>
                    ))}
                  </select>
                  {createForm.formState.errors.owningDepartmentId?.message && (
                    <p className="mt-1.5 text-sm text-error-600" role="alert">
                      {createForm.formState.errors.owningDepartmentId.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="create-visibility" required>
                    Visibility
                  </Label>
                  <select
                    id="create-visibility"
                    className="input"
                    {...createForm.register('visibility')}
                  >
                    <option value="PUBLIC_INTERNAL">Public Internal</option>
                    <option value="RESTRICTED_DEPARTMENT">Restricted Department</option>
                  </select>
                </div>
                <Input
                  label="Review Cycle (Months)"
                  type="number"
                  min={1}
                  max={120}
                  error={createForm.formState.errors.reviewFrequencyMonths?.message}
                  {...createForm.register('reviewFrequencyMonths', { valueAsNumber: true })}
                />
                <Input
                  label="Ack Due Days"
                  type="number"
                  min={1}
                  max={365}
                  error={createForm.formState.errors.acknowledgmentDueDays?.message}
                  {...createForm.register('acknowledgmentDueDays', { valueAsNumber: true })}
                />
              </div>

              <div>
                <Label htmlFor="create-summary" required>
                  Summary
                </Label>
                <textarea
                  id="create-summary"
                  rows={2}
                  className="input"
                  placeholder="Concise executive summary of this policy..."
                  {...createForm.register('summary')}
                />
                {createForm.formState.errors.summary?.message && (
                  <p className="mt-1.5 text-sm text-error-600" role="alert">
                    {createForm.formState.errors.summary.message}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="create-content" required>
                  Policy Content (v1.0)
                </Label>
                <textarea
                  id="create-content"
                  rows={6}
                  className="input"
                  placeholder="Full policy text, scope, responsibilities, and compliance requirements..."
                  {...createForm.register('content')}
                />
                {createForm.formState.errors.content?.message && (
                  <p className="mt-1.5 text-sm text-error-600" role="alert">
                    {createForm.formState.errors.content.message}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-neutral-200">
                <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={isSubmitting}>
                  Create Policy
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={editForm.handleSubmit(handleEdit)} className="space-y-4" noValidate>
              <Input
                label="Policy Title"
                error={editForm.formState.errors.title?.message}
                {...editForm.register('title')}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="edit-categoryId" required>
                    Category
                  </Label>
                  <select
                    id="edit-categoryId"
                    className="input"
                    {...editForm.register('categoryId')}
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label htmlFor="edit-owningDepartmentId" required>
                    Owning Department
                  </Label>
                  <select
                    id="edit-owningDepartmentId"
                    className="input"
                    {...editForm.register('owningDepartmentId')}
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="edit-visibility" required>
                    Visibility
                  </Label>
                  <select
                    id="edit-visibility"
                    className="input"
                    {...editForm.register('visibility')}
                  >
                    <option value="PUBLIC_INTERNAL">Public Internal</option>
                    <option value="RESTRICTED_DEPARTMENT">Restricted Department</option>
                  </select>
                </div>

                <Input
                  label="Review Cycle (Months)"
                  type="number"
                  min={1}
                  max={120}
                  error={editForm.formState.errors.reviewFrequencyMonths?.message}
                  {...editForm.register('reviewFrequencyMonths', { valueAsNumber: true })}
                />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-neutral-200">
                <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={isSubmitting}>
                  Save Metadata
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

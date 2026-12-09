import type { PolicyVersionStatus } from '../../types/api';
import { Badge, type BadgeProps } from '../ui/Badge';

const STATUS_CONFIG: Record<
  PolicyVersionStatus,
  { label: string; variant: BadgeProps['variant'] }
> = {
  DRAFT: { label: 'Draft', variant: 'neutral' },
  IN_REVIEW: { label: 'In Review', variant: 'primary' },
  REVISION_REQUIRED: { label: 'Revision Required', variant: 'warning' },
  PENDING_APPROVAL: { label: 'Pending Approval', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'primary' },
  SCHEDULED_PUBLICATION: { label: 'Scheduled', variant: 'primary' },
  PUBLISHED: { label: 'Published', variant: 'success' },
  SUPERSEDED: { label: 'Superseded', variant: 'neutral' },
  ARCHIVED: { label: 'Archived', variant: 'error' },
};

export function PolicyStatusBadge({
  status,
  className,
}: {
  status: PolicyVersionStatus;
  className?: string;
}) {
  const cfg = STATUS_CONFIG[status] ?? { label: status, variant: 'neutral' as const };
  return (
    <Badge variant={cfg.variant} className={className}>
      {cfg.label}
    </Badge>
  );
}

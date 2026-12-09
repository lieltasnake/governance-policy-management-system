import { cn } from '../../lib/utils';
import { X, AlertCircle, CheckCircle, Info, AlertTriangle } from 'lucide-react';

export interface AlertProps {
  variant?: 'error' | 'success' | 'warning' | 'info';
  title?: string;
  message: string;
  onDismiss?: () => void;
  className?: string;
}

export function Alert({ variant = 'error', title, message, onDismiss, className }: AlertProps) {
  const variants = {
    error: {
      icon: AlertCircle,
      bg: 'bg-error-50',
      border: 'border-error-200',
      text: 'text-error-800',
      iconColor: 'text-error-600',
    },
    success: {
      icon: CheckCircle,
      bg: 'bg-success-50',
      border: 'border-success-200',
      text: 'text-success-800',
      iconColor: 'text-success-600',
    },
    warning: {
      icon: AlertTriangle,
      bg: 'bg-warning-50',
      border: 'border-warning-200',
      text: 'text-warning-800',
      iconColor: 'text-warning-600',
    },
    info: {
      icon: Info,
      bg: 'bg-primary-50',
      border: 'border-primary-200',
      text: 'text-primary-800',
      iconColor: 'text-primary-600',
    },
  };

  const { icon: Icon, bg, border, text, iconColor } = variants[variant];

  return (
    <div
      className={cn('flex gap-3 p-4 rounded-lg border', bg, border, text, className)}
      role="alert"
    >
      <Icon className={cn('h-5 w-5 flex-shrink-0', iconColor)} aria-hidden="true" />
      <div className="flex-1">
        {title && <h4 className="font-medium">{title}</h4>}
        <p className={cn(title ? 'mt-1' : '', 'text-sm')}>{message}</p>
      </div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className={cn('flex-shrink-0 p-1 rounded hover:bg-black/5 transition-colors', iconColor)}
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
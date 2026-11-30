import React from 'react';
import { Loader2, Inbox, AlertCircle } from 'lucide-react';
import { AppButton } from './AppButton';

export function LoadingState({ message = 'Loading...' }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      <Loader2 className="w-5 h-5 text-accent animate-spin mb-2.5" />
      <p className="text-sm text-ink-muted">{message}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center border border-dashed border-line rounded-card bg-surface">
      <Inbox className="w-6 h-6 text-ink-subtle mb-2.5" />
      <p className="text-sm font-medium text-ink">{title}</p>
      {description && <p className="text-xs text-ink-muted mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex items-start gap-3 p-4 rounded-card bg-status-errorBg border border-status-errorBorder text-status-errorText">
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="flex-1 text-sm">{message}</div>
      {onRetry && (
        <AppButton variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </AppButton>
      )}
    </div>
  );
}

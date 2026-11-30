import React from 'react';
import { cn } from '@/lib/utils';

interface AppCardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
}

export function AppCard({ className, padded = true, children, ...props }: AppCardProps) {
  return (
    <div
      className={cn(
        'bg-surface border border-line rounded-card',
        padded && 'p-5',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

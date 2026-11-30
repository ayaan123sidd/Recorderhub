import React from 'react';
import { cn } from '@/lib/utils';

interface AppInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  icon?: React.ReactNode;
}

export function AppInput({ icon, className, ...props }: AppInputProps) {
  return (
    <div
      className={cn(
        'flex items-center w-full h-10 bg-surface border border-line rounded-control px-3 gap-2.5 transition-colors duration-150 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15',
        className,
      )}
    >
      {icon && <span className="text-ink-subtle shrink-0">{icon}</span>}
      <input
        className="bg-transparent text-ink placeholder:text-ink-subtle outline-none text-sm w-full h-full"
        {...props}
      />
    </div>
  );
}

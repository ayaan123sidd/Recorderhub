'use client';

import React from 'react';
import { usePathname } from 'next/navigation';

/**
 * Smooth GPU-composited fade + subtle slide transition on route changes.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="page-transition-enter">
      {children}
    </div>
  );
}

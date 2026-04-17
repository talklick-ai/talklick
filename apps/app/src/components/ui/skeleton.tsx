import type * as React from 'react';
import { cn } from '@/lib/utils';

/** Loading placeholder. Subtle pulse — never busy on its own, always paired with layout. */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={cn('animate-pulse rounded-md bg-muted', className)}
      {...props}
    />
  );
}

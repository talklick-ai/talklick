import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    ref={ref}
    className={cn(
      // Form chrome — flat surface, soft border, subtle inner shadow on focus.
      'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs',
      'transition-[border-color,box-shadow,background-color] duration-[var(--duration)] ease-[var(--ease-out)]',
      'placeholder:text-muted-foreground/70',
      'file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
      'hover:border-foreground/15',
      'focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30',
      'disabled:cursor-not-allowed disabled:bg-muted/40 disabled:opacity-70',
      'aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive/30',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-[88px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs',
      'transition-[border-color,box-shadow,background-color] duration-[var(--duration)] ease-[var(--ease-out)]',
      'placeholder:text-muted-foreground/70',
      'hover:border-foreground/15',
      'focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30',
      'disabled:cursor-not-allowed disabled:bg-muted/40 disabled:opacity-70',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

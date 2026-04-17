import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  // Base — typography, focus ring, disabled, transitions, single icon-children alignment.
  [
    'group inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap',
    'rounded-md text-sm font-medium tracking-tight',
    'transition-[background,color,box-shadow,transform] duration-[var(--duration)] ease-[var(--ease-out)]',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
    'disabled:pointer-events-none disabled:opacity-50',
    'active:scale-[0.98]',
    '[&>svg]:size-4 [&>svg]:shrink-0',
  ].join(' '),
  {
    variants: {
      variant: {
        // Filled brand button. Subtle shadow on hover, no shadow when active.
        default: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/92 hover:shadow-md',
        // Tonal — soft brand chip; great for secondary CTAs without competing with `default`.
        soft: 'bg-primary-soft text-primary hover:bg-primary-soft/80',
        // Outline — neutral, expresses "secondary action".
        outline:
          'border border-border bg-background text-foreground shadow-xs hover:bg-accent hover:text-accent-foreground',
        // Secondary — solid neutral, used when an outline would feel weak (e.g. dialog footers).
        secondary: 'bg-secondary text-secondary-foreground shadow-xs hover:bg-secondary/80',
        // Ghost — silent, for inline actions in dense rows.
        ghost: 'text-foreground hover:bg-accent hover:text-accent-foreground',
        // Link — text-only.
        link: 'text-primary underline-offset-4 hover:underline',
        // Destructive — for irreversible actions only.
        destructive: 'bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90',
      },
      size: {
        sm: 'h-8 rounded-md px-3 text-xs',
        default: 'h-9 px-4',
        lg: 'h-10 rounded-md px-5 text-base',
        icon: 'h-9 w-9 p-0',
        'icon-sm': 'h-8 w-8 p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : (type ?? 'button')}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };

import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as React from 'react';
import { cn } from '@/lib/utils';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

export const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = 'center', sideOffset = 6, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      className={cn(
        'z-50 rounded-lg border bg-popover p-2 text-popover-foreground shadow-md outline-none',
        // Anchored animations: Radix sets an inline `transform: translate(Xpx,Ypx)`
        // to pin the panel; we only animate opacity + individual `scale` so
        // we never overwrite that translate and no first-paint flash occurs.
        'data-[state=open]:animate-[anchor-show_120ms_var(--ease-out)]',
        'data-[state=closed]:animate-[anchor-hide_80ms_var(--ease-in-out)]',
        'origin-[var(--radix-popover-content-transform-origin)]',
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

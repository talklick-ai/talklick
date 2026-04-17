import * as AvatarPrimitive from '@radix-ui/react-avatar';
import { type ComponentPropsWithoutRef, type ElementRef, forwardRef, useMemo } from 'react';
import { cn } from '@/lib/utils';

const SIZE_CLASS = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-xl',
} as const;

export type AvatarSize = keyof typeof SIZE_CLASS;

interface AvatarProps extends ComponentPropsWithoutRef<typeof AvatarPrimitive.Root> {
  size?: AvatarSize;
}

export const Avatar = forwardRef<ElementRef<typeof AvatarPrimitive.Root>, AvatarProps>(
  ({ className, size = 'md', ...props }, ref) => (
    <AvatarPrimitive.Root
      ref={ref}
      className={cn(
        'relative flex shrink-0 overflow-hidden rounded-full',
        SIZE_CLASS[size],
        className,
      )}
      {...props}
    />
  ),
);
Avatar.displayName = 'Avatar';

export const AvatarImage = forwardRef<
  ElementRef<typeof AvatarPrimitive.Image>,
  ComponentPropsWithoutRef<typeof AvatarPrimitive.Image>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Image
    ref={ref}
    className={cn('aspect-square h-full w-full object-cover', className)}
    {...props}
  />
));
AvatarImage.displayName = 'AvatarImage';

/**
 * Hue map for tonal initials. We hash the seed (handle / id) to a fixed slot
 * so the same actor always gets the same hue. Twelve evenly-spaced hues keep
 * adjacent rows visually distinct without becoming clownish.
 */
const TONES = [
  { bg: 'hsl(252 70% 92%)', fg: 'hsl(252 70% 32%)' },
  { bg: 'hsl(0 70% 92%)', fg: 'hsl(0 70% 36%)' },
  { bg: 'hsl(20 75% 90%)', fg: 'hsl(20 80% 32%)' },
  { bg: 'hsl(45 90% 86%)', fg: 'hsl(35 85% 28%)' },
  { bg: 'hsl(135 50% 88%)', fg: 'hsl(135 60% 26%)' },
  { bg: 'hsl(160 50% 86%)', fg: 'hsl(160 60% 26%)' },
  { bg: 'hsl(190 65% 88%)', fg: 'hsl(195 70% 28%)' },
  { bg: 'hsl(210 70% 90%)', fg: 'hsl(212 70% 32%)' },
  { bg: 'hsl(228 75% 92%)', fg: 'hsl(228 75% 36%)' },
  { bg: 'hsl(280 60% 92%)', fg: 'hsl(280 60% 36%)' },
  { bg: 'hsl(310 60% 92%)', fg: 'hsl(310 65% 36%)' },
  { bg: 'hsl(340 70% 92%)', fg: 'hsl(340 70% 36%)' },
];

function hashIndex(seed: string, max: number): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h % max;
}

export const AvatarFallback = forwardRef<
  ElementRef<typeof AvatarPrimitive.Fallback>,
  ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback> & {
    /** When provided, picks a stable tonal background per actor. */
    seed?: string;
  }
>(({ className, seed, style, ...props }, ref) => {
  const tone = useMemo(() => (seed ? TONES[hashIndex(seed, TONES.length)] : null), [seed]);
  return (
    <AvatarPrimitive.Fallback
      ref={ref}
      className={cn(
        'flex h-full w-full items-center justify-center rounded-full font-semibold uppercase tracking-tight',
        !tone && 'bg-muted text-muted-foreground',
        className,
      )}
      style={tone ? { backgroundColor: tone.bg, color: tone.fg, ...style } : style}
      {...props}
    />
  );
});
AvatarFallback.displayName = 'AvatarFallback';

/** Pull two-letter initials from a handle or display name. */
export function initialsOf(input: string): string {
  const cleaned = input.replace(/^@/, '').trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/\s|[._-]/).filter(Boolean);
  const [first, second] = parts;
  if (first && second) {
    return (first.charAt(0) + second.charAt(0)).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

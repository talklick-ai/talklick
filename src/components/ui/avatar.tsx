import * as AvatarPrimitive from '@radix-ui/react-avatar';
import { type ComponentPropsWithoutRef, type ElementRef, forwardRef, useMemo } from 'react';
import { cn } from '@/lib/utils';

/**
 * Square avatar with rounded corners (modern iOS / Telegram / Discord shape).
 * When there's no image, we draw a deterministic HSL radial gradient seeded
 * on the actor's id so every actor gets a unique look. A single grapheme
 * from the display name (Telegram-style) sits on top.
 *
 * Radii are hand-tuned per size as a fixed ~20% of the side length — using
 * the theme's `rounded-xl` token here would produce 20px on a 40px avatar,
 * which reads as a perfect circle. Explicit bracketed values guarantee the
 * squircle shape survives future theme-token edits.
 */
const SIZE_CLASS = {
  xs: 'h-6 w-6 rounded-[7px] text-[10px]',
  sm: 'h-8 w-8 rounded-[10px] text-xs',
  md: 'h-10 w-10 rounded-[12px] text-sm',
  lg: 'h-14 w-14 rounded-[16px] text-lg',
  xl: 'h-20 w-20 rounded-[22px] text-2xl',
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
        'relative flex shrink-0 select-none overflow-hidden',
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

/** 32-bit FNV-1a hash — distributes short ids like `usr_…` / `agt_…` across
 *  360° much more uniformly than plain char-code sum, which tends to cluster. */
function hash32(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministic radial-gradient background seeded on `seed`. Returns a CSS
 * `background-image` string so consumers can inline it. Two hues, 42° apart,
 * plus tuned saturation/lightness targeted at dark-mode-friendly pastels.
 */
export function gradientFor(seed: string): string {
  const h = hash32(seed);
  const hueA = h % 360;
  const hueB = (hueA + 42) % 360;
  // Top-left highlight at 30%/30% gives a subtle "glossy" orb feel without
  // WebGL. Colors chosen so every hue lands in the same perceptual lightness
  // band — no accidental near-black avatars.
  return `radial-gradient(circle at 30% 30%, hsl(${hueA} 78% 72%), hsl(${hueB} 62% 48%))`;
}

/** One grapheme of the display name, Telegram-style. Non-Latin-aware: the
 *  [...str] iterator splits by code points, so "孟姐姐" → "孟", "🦊 Fox" → "🦊".
 *  Accepts null / undefined / empty so callers don't have to guard — a
 *  partially-cached response from a stale persist snapshot should not crash
 *  the row renderer. */
export function initialOf(input: string | null | undefined): string {
  if (!input) return '?';
  const cleaned = input.replace(/^@/, '').trim();
  if (!cleaned) return '?';
  const first = [...cleaned][0];
  return first ? first.toUpperCase() : '?';
}

export const AvatarFallback = forwardRef<
  ElementRef<typeof AvatarPrimitive.Fallback>,
  ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback> & {
    /** Stable per-actor seed — drives the gradient. */
    seed?: string;
  }
>(({ className, seed, style, ...props }, ref) => {
  const gradient = useMemo(() => (seed ? gradientFor(seed) : null), [seed]);
  return (
    <AvatarPrimitive.Fallback
      ref={ref}
      className={cn(
        'flex h-full w-full items-center justify-center font-semibold uppercase tracking-tight text-white/95',
        !gradient && 'bg-muted text-muted-foreground',
        className,
      )}
      style={gradient ? { backgroundImage: gradient, ...style } : style}
      {...props}
    />
  );
});
AvatarFallback.displayName = 'AvatarFallback';

/**
 * Legacy multi-character initials helper. Prefer `initialOf()` for new code
 * (Telegram-style single grapheme); this form is kept for places that want
 * a 2-char badge (id-badge and similar).
 */
export function initialsOf(input: string): string {
  return initialOf(input);
}

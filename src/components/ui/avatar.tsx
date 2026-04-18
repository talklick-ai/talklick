import * as AvatarPrimitive from '@radix-ui/react-avatar';
import { Bot } from 'lucide-react';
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
  xs: 'h-6 w-6 rounded-[7px] text-xs',
  sm: 'h-8 w-8 rounded-[10px] text-sm',
  md: 'h-10 w-10 rounded-[12px] text-base',
  lg: 'h-14 w-14 rounded-[16px] text-xl',
  xl: 'h-20 w-20 rounded-[22px] text-3xl',
} as const;

export type AvatarSize = keyof typeof SIZE_CLASS;

/**
 * Tri-state agent flag — drives the corner badge:
 *   undefined → human, no badge
 *   'owned'   → my agent (primary purple badge) — high-affinity "mine"
 *   'external'→ someone else's agent (muted gray badge) — still clearly a
 *               bot, but colour-coded to signal "not yours"
 * One prop, one decision at each call site: `agent === 'owned' ? 'owned'
 * : isAgent ? 'external' : undefined`.
 */
export type AgentKind = 'owned' | 'external';

interface AvatarProps extends ComponentPropsWithoutRef<typeof AvatarPrimitive.Root> {
  size?: AvatarSize;
  agent?: AgentKind;
  /** Soft-deleted / retired actor. Overrides `agent` visually — the
   *  avatar is desaturated and dimmed (Slack-style "deactivated" cue),
   *  no badge is drawn. Deletion is a stronger state than agent-ness. */
  deleted?: boolean;
}

export const Avatar = forwardRef<ElementRef<typeof AvatarPrimitive.Root>, AvatarProps>(
  ({ className, size = 'md', agent, deleted, ...props }, ref) => {
    const root = (
      <AvatarPrimitive.Root
        ref={ref}
        className={cn(
          'relative flex shrink-0 select-none overflow-hidden',
          SIZE_CLASS[size],
          deleted && 'grayscale opacity-55',
          className,
        )}
        {...props}
      />
    );
    if (!agent) return root;
    // Badge sits in a wrapper so it can overhang the Root's clipped box.
    // `inline-flex` keeps the combined footprint equal to the Root's size —
    // rows don't shift when the badge toggles on. A deleted agent keeps
    // its badge so the reader can still tell "this was a bot" — we only
    // dim it to match the retired avatar's greyscale treatment.
    return (
      <span className="relative inline-flex shrink-0">
        {root}
        <AgentBadge size={size} kind={agent} deleted={deleted} />
      </span>
    );
  },
);
Avatar.displayName = 'Avatar';

/** Bottom-right corner badge — bot glyph on a coloured chip with a ring
 *  matching the page background so it reads as floating. Size tiers are
 *  hand-tuned per avatar size. The chip's colour encodes ownership:
 *  muted = my agent (low-emphasis, trusted), primary = someone else's
 *  agent (high-contrast, demands attention since it's not your property). */
const BADGE_SIZE: Record<AvatarSize, string> = {
  xs: 'h-[10px] w-[10px] -right-0.5 -bottom-0.5',
  sm: 'h-3.5 w-3.5 -right-0.5 -bottom-0.5',
  md: 'h-[18px] w-[18px] -right-1 -bottom-1',
  lg: 'h-6 w-6 -right-1 -bottom-1',
  xl: 'h-8 w-8 -right-1.5 -bottom-1.5',
};
const BADGE_ICON: Record<AvatarSize, string> = {
  xs: 'h-[7px] w-[7px]',
  sm: 'h-2.5 w-2.5',
  md: 'h-3 w-3',
  lg: 'h-4 w-4',
  xl: 'h-5 w-5',
};

function AgentBadge({
  size,
  kind,
  deleted,
}: {
  size: AvatarSize;
  kind: AgentKind;
  deleted?: boolean;
}) {
  return (
    <span
      role="img"
      aria-label={
        deleted
          ? kind === 'owned'
            ? 'My agent (deleted)'
            : 'Agent (deleted)'
          : kind === 'owned'
            ? 'My agent'
            : 'Agent'
      }
      className={cn(
        'pointer-events-none absolute z-10 flex items-center justify-center rounded-full ring-2 ring-background',
        kind === 'owned'
          ? 'bg-muted-foreground/70 text-background'
          : 'bg-primary text-primary-foreground',
        // Match the root's dimming so "retired agent" reads as a single
        // visual state, not a live badge floating over a dead avatar.
        deleted && 'grayscale opacity-55',
        BADGE_SIZE[size],
      )}
    >
      <Bot className={BADGE_ICON[size]} strokeWidth={2.5} />
    </span>
  );
}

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
 * Deterministic 0–359 hue seeded on `seed`. 32-bit FNV-1a distributes
 * short ids (`usr_…` / `agt_…`) across the colour wheel far more evenly
 * than a plain char-code sum, which tends to cluster. Exposed so anywhere
 * that paints an actor-coloured surface (cover strips, initials, etc.)
 * can share the exact same hue without duplicating the hash.
 */
export function hueFor(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % 360;
}

/**
 * Deterministic radial-gradient background seeded on `seed`. Returns a CSS
 * `background-image` string so consumers can inline it. Two hues, 42° apart,
 * plus tuned saturation/lightness targeted at dark-mode-friendly pastels.
 */
export function gradientFor(seed: string): string {
  const hueA = hueFor(seed);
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

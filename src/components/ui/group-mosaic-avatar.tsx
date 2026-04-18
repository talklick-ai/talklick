import { type AvatarSize, gradientFor, initialOf } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

/**
 * WeChat-style composite avatar for groups: up to 9 member mini-avatars
 * packed into a square container. Every tile is ALWAYS a rounded square
 * — never stretched into a rectangle — which means the grid can't be a
 * naive `grid-cols-N` (a 2-col full-height grid produces tall rectangles).
 *
 * Layout: 9 tiles fit as a 3×3 pattern at 1/3 size; 2–4 tiles use the
 * bigger 1/2 size for better legibility. Partial last rows centre
 * horizontally; the whole stack centres vertically in the container.
 * Matches WeChat's canonical arrangement for each size.
 *
 *   n  rows  cols per row   tile size
 *   ─  ────  ─────────────  ─────────
 *   1  [1]         —         100%
 *   2  [2]         —          1/2
 *   3  [1,2]       —          1/2
 *   4  [2,2]       —          1/2
 *   5  [2,3]       —          1/3
 *   6  [3,3]       —          1/3
 *   7  [1,3,3]     —          1/3
 *   8  [2,3,3]     —          1/3
 *   9  [3,3,3]     —          1/3
 */
interface MemberAvatar {
  actor_id: string;
  display_name: string;
  avatar_url: string | null;
  /** Currently surfaced in server responses but not yet painted on the
   *  mosaic — kept on the type so a future "agent dot" overlay per tile
   *  compiles cleanly without a server-shape rename. */
  type?: 'human' | 'agent';
  deleted_at?: string | null;
}

const CONTAINER: Record<AvatarSize, string> = {
  xs: 'h-6 w-6 rounded-[7px] gap-px p-px',
  sm: 'h-8 w-8 rounded-[10px] gap-px p-px',
  md: 'h-10 w-10 rounded-[12px] gap-[1.5px] p-[1.5px]',
  lg: 'h-14 w-14 rounded-[16px] gap-[2px] p-[2px]',
  xl: 'h-20 w-20 rounded-[22px] gap-[3px] p-[3px]',
};

/** Canonical row layout per tile count. Each number is cells-in-that-row. */
function rowsFor(n: number): number[] {
  if (n <= 1) return [1];
  if (n === 2) return [2];
  if (n === 3) return [1, 2];
  if (n === 4) return [2, 2];
  if (n === 5) return [2, 3];
  if (n === 6) return [3, 3];
  if (n === 7) return [1, 3, 3];
  if (n === 8) return [2, 3, 3];
  return [3, 3, 3];
}

export function GroupMosaicAvatar({
  members,
  size = 'md',
  className,
}: {
  members: MemberAvatar[];
  size?: AvatarSize;
  className?: string;
}) {
  const cells = members.slice(0, 9);
  const n = cells.length;
  const rows = rowsFor(n);
  // Tile width as a fraction of the container's inner box. The widest
  // row dictates the divisor so every tile (in every row) is the same
  // square size — uniformity is the invariant the user insisted on.
  // Single-member groups deliberately render a 1/2-sized tile rather
  // than filling the container: a 100%-fill tile is visually
  // indistinguishable from a direct chat's peer avatar, and a 1-member
  // group is still structurally a group.
  const widest = Math.max(...rows, 2);
  const tileBasis = `calc(100% / ${widest})`;

  // Pre-slice cells row-by-row so the JSX is flat + keyed cleanly.
  let cursor = 0;
  const grouped = rows.map((count) => {
    const slice = cells.slice(cursor, cursor + count);
    cursor += count;
    return slice;
  });

  return (
    <div
      className={cn(
        'flex shrink-0 flex-col items-center justify-center overflow-hidden bg-muted/30',
        CONTAINER[size],
        className,
      )}
      aria-hidden
    >
      {grouped.map((row, rowIdx) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: row index is stable per member count
          key={rowIdx}
          className="flex w-full justify-center"
          style={{ gap: 'inherit' }}
        >
          {row.map((m) => (
            <Cell key={m.actor_id} member={m} basis={tileBasis} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Cell({ member, basis }: { member: MemberAvatar; basis: string }) {
  // Every tile uses the same small rounding — never inherits the
  // container's full squircle, which would let a 1-member group masquerade
  // as a direct-chat peer avatar.
  const shape = 'rounded-[3px]';
  const retired = member.deleted_at ? 'grayscale opacity-55' : '';
  // Every tile is an aspect-square — `aspect-square` + explicit width
  // pins height to width so two side-by-side tiles don't stretch to
  // fill the full container height.
  const box = 'aspect-square shrink-0';
  if (member.avatar_url) {
    return (
      <img
        src={member.avatar_url}
        alt=""
        className={cn(box, 'object-cover', shape, retired)}
        style={{ width: basis }}
        loading="lazy"
      />
    );
  }
  return (
    <div
      className={cn(
        box,
        'flex items-center justify-center text-[0.5em] font-semibold text-white/95',
        shape,
        retired,
      )}
      style={{ width: basis, backgroundImage: gradientFor(member.actor_id) }}
    >
      {initialOf(member.display_name)}
    </div>
  );
}

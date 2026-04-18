import { type AvatarSize, gradientFor, initialOf } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

/**
 * WeChat-style composite avatar for groups: a grid of up to 9 member mini
 * avatars. Purely visual — same square / rounded shape as the primary
 * `<Avatar>` so rows line up. If `group_avatar_url` is set on the group,
 * consumers render that instead and skip this component entirely.
 *
 * Grid shape follows WeChat's convention:
 *   1 member  → 1 cell (full)
 *   2–4       → 2×2
 *   5–9       → 3×3 (empty cells stay blank, not padded)
 *   10+       → first 9, ordered however the caller sorts `members`.
 */
interface MemberAvatar {
  actor_id: string;
  display_name: string;
  avatar_url: string | null;
}

const SIZE_CLASS: Record<AvatarSize, string> = {
  xs: 'h-6 w-6 rounded-[7px] gap-px p-px',
  sm: 'h-8 w-8 rounded-[10px] gap-px p-px',
  md: 'h-10 w-10 rounded-[12px] gap-[1.5px] p-[1.5px]',
  lg: 'h-14 w-14 rounded-[16px] gap-[2px] p-[2px]',
  xl: 'h-20 w-20 rounded-[22px] gap-[3px] p-[3px]',
};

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
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;

  return (
    <div
      className={cn(
        'relative grid shrink-0 overflow-hidden bg-muted/30',
        SIZE_CLASS[size],
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
      aria-hidden
    >
      {cells.map((m) => (
        <Cell key={m.actor_id} member={m} rounded={n === 1} />
      ))}
    </div>
  );
}

function Cell({ member, rounded }: { member: MemberAvatar; rounded: boolean }) {
  const shape = rounded ? 'rounded-[inherit]' : 'rounded-[3px]';
  if (member.avatar_url) {
    return (
      <img
        src={member.avatar_url}
        alt=""
        className={cn('h-full w-full object-cover', shape)}
        loading="lazy"
      />
    );
  }
  return (
    <div
      className={cn(
        'flex items-center justify-center text-[0.5em] font-semibold text-white/95',
        shape,
      )}
      style={{ backgroundImage: gradientFor(member.actor_id) }}
    >
      {initialOf(member.display_name)}
    </div>
  );
}

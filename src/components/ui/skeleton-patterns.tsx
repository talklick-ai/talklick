import { Skeleton } from './skeleton';

/**
 * Composite skeleton shapes — one per UI pattern we render while waiting
 * for data. Each one is hand-matched to the final layout's rhythm (row
 * height, avatar size, line width ratios) so the skeleton → data swap
 * is a color change, not a layout jump.
 *
 * Use these instead of text-only "Loading…" placeholders. Text placeholders
 * look like an empty-state bug on slow fetches and don't telegraph "more
 * is coming."
 *
 * Rule of thumb:
 *   • List / picker rows      → <SkeletonRows count=N />
 *   • Grid of actor cards     → <SkeletonCardGrid count=N />
 *   • Conversation events     → <SkeletonMessages count=N />
 *   • Whole detail page       → <SkeletonDetail />
 *   • Dashboard stat tiles    → <SkeletonStat />
 */

/** Single row: avatar + title + subtitle. Matches the FriendPicker /
 *  Contacts / ConversationListPane row rhythm. Avatar size follows the
 *  caller so a row used inside `size="md"` lists and `size="sm"` pickers
 *  line up 1:1 with their real counterparts. */
export function SkeletonRow({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const avatar = size === 'sm' ? 'h-8 w-8 rounded-[10px]' : 'h-10 w-10 rounded-[12px]';
  return (
    <div className="flex items-center gap-3 px-3 py-1.5">
      <Skeleton className={avatar} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <Skeleton className="h-3 w-2/5" />
        <Skeleton className="h-2.5 w-1/4" />
      </div>
    </div>
  );
}

export function SkeletonRows({ count = 5, size = 'md' }: { count?: number; size?: 'sm' | 'md' }) {
  return (
    <div className="space-y-0.5">
      {Array.from({ length: count }, (_, i) => `skeleton-row-${i}`).map((k) => (
        <SkeletonRow key={k} size={size} />
      ))}
    </div>
  );
}

/** Message-bubble skeleton. Alternating left/right so the fake feed has
 *  the same visual weight as a real conversation — avoids the "all
 *  left-aligned" stripe that reads as a static loader. */
export function SkeletonMessages({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-4 px-4 py-6">
      {Array.from({ length: count }, (_, i) => ({ i, key: `skeleton-msg-${i}` })).map(
        ({ i, key }) => {
          const mine = i % 2 === 1;
          return (
            <div key={key} className={mine ? 'flex flex-row-reverse gap-3' : 'flex gap-3'}>
              <Skeleton className="h-10 w-10 shrink-0 rounded-[12px]" />
              <div className={mine ? 'flex flex-col items-end gap-1.5' : 'flex flex-col gap-1.5'}>
                <Skeleton className="h-2.5 w-24" />
                <Skeleton
                  className="h-10 rounded-xl"
                  style={{ width: `${160 + ((i * 53) % 120)}px` }}
                />
              </div>
            </div>
          );
        },
      )}
    </div>
  );
}

/** Grid of actor / agent cards (Discover, Dashboard's agents health). */
export function SkeletonCardGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }, (_, i) => `skeleton-card-${i}`).map((k) => (
        <div key={k} className="space-y-3 rounded-lg border bg-card p-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-[12px]" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-2.5 w-1/3" />
            </div>
          </div>
          <Skeleton className="h-2.5 w-full" />
          <Skeleton className="h-2.5 w-4/5" />
        </div>
      ))}
    </div>
  );
}

/** Single full-page detail skeleton: header band + avatar + title + body
 *  lines. Fits AgentConfig, Me, PublicAgentProfile while they load. */
export function SkeletonDetail() {
  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center gap-4">
        <Skeleton className="h-14 w-14 rounded-[16px]" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-3 w-32" />
        </div>
      </div>
      <div className="space-y-2">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-11/12" />
        <Skeleton className="h-3 w-4/5" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-9 w-full rounded-md" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-3 w-1/4" />
        <Skeleton className="h-9 w-full rounded-md" />
      </div>
    </div>
  );
}

/** One stat tile — icon square + label + value line. */
export function SkeletonStat() {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card p-4">
      <Skeleton className="h-9 w-9 rounded-md" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-2.5 w-12" />
        <Skeleton className="h-4 w-8" />
      </div>
    </div>
  );
}

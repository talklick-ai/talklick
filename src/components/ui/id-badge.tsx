import { cn } from '@/lib/utils';
import { CopyButton } from './copy-button';

/**
 * Compact, unobtrusive display for a technical identifier (actor_id,
 * event_id, etc.) alongside a one-click copy affordance. Designed to sit
 * next to a display name or in a secondary line — mono font, subtle
 * background, never the visual focus.
 *
 *   <IdBadge value={agent.actor_id} />
 *   <IdBadge value={agent.actor_id} truncate={12} label="Agent ID" />
 */
interface Props {
  value: string;
  /**
   * If provided and the value is longer than `truncate + 3`, the middle
   * is elided with `…` so the full id stays recognizable at a glance.
   * 0 / undefined disables truncation.
   */
  truncate?: number;
  /** Tooltip / a11y label for the copy button (defaults to "Copy id"). */
  label?: string;
  /** Wider variant for places with more room (settings header). */
  size?: 'sm' | 'md';
  className?: string;
}

function elide(value: string, keep: number): string {
  if (keep <= 0 || value.length <= keep + 3) return value;
  const left = Math.ceil(keep / 2);
  const right = Math.floor(keep / 2);
  return `${value.slice(0, left)}…${value.slice(-right)}`;
}

export function IdBadge({ value, truncate, label, size = 'sm', className }: Props) {
  const shown = truncate ? elide(value, truncate) : value;
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/40 text-muted-foreground',
        size === 'sm' ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-xs',
        className,
      )}
    >
      <span className="truncate font-mono tabular-nums" title={value}>
        {shown}
      </span>
      <CopyButton value={value} size="xs" label={label ?? 'Copy id'} />
    </span>
  );
}

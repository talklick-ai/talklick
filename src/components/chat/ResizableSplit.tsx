import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Two-column splitter with a subtle resize handle on the dividing line.
 *
 *   • Hovering the divider reveals a 1px → 2px wide primary-tinted pill
 *     whose vertical position tracks the cursor's Y (but not X, because the
 *     handle lives ON the vertical line itself — there's nothing to slide
 *     sideways before a drag begins).
 *   • Pressing-and-dragging resizes the left panel within
 *     `[minWidth, maxWidth]`. The right panel absorbs/yields space.
 *   • Double-clicking the divider resets to `defaultWidth`.
 *
 * The width is persisted to `localStorage[storageKey]` on drag-end so it
 * survives reloads, without hammering storage during the mouse move.
 */
interface Props {
  storageKey: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  left: ReactNode;
  right: ReactNode;
}

function loadStoredWidth(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === 'undefined') return fallback;
  const raw = window.localStorage.getItem(key);
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function ResizableSplit({
  storageKey,
  defaultWidth,
  minWidth,
  maxWidth,
  left,
  right,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [leftWidth, setLeftWidth] = useState(() =>
    loadStoredWidth(storageKey, defaultWidth, minWidth, maxWidth),
  );
  const [dragging, setDragging] = useState(false);
  const [hoverY, setHoverY] = useState<number | null>(null);

  // Global mouse handlers during drag. Attached to `window` so the cursor
  // doesn't have to stay over the divider for the drag to keep updating —
  // users naturally drift horizontally far past the 2px hit zone.
  useEffect(() => {
    if (!dragging) return;
    function onMove(e: MouseEvent) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const next = Math.min(maxWidth, Math.max(minWidth, e.clientX - rect.left));
      setLeftWidth(next);
    }
    function onUp() {
      setDragging(false);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [dragging, minWidth, maxWidth]);

  // Persist once per drag end (or reset), not on every mousemove frame.
  useEffect(() => {
    if (dragging) return;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(storageKey, String(leftWidth));
    }
  }, [dragging, leftWidth, storageKey]);

  return (
    <div ref={containerRef} className="flex min-h-0 flex-1">
      <div style={{ width: leftWidth }} className="shrink-0 overflow-hidden">
        {left}
      </div>

      {/* Divider: 0-width flex item that anchors an 8px wide absolute hit
          zone straddling the 1px visible line. The 0-width keeps the math
          trivial — left + 0 + right = total. */}
      <div className="relative w-0 shrink-0">
        {/* biome-ignore lint/a11y/useSemanticElements: a draggable splitter
            is conceptually an ARIA separator widget, not an `<hr>` — the
            latter has no input role and can't carry tabIndex / drag events. */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize conversation list"
          aria-valuenow={Math.round(leftWidth)}
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          tabIndex={-1}
          onMouseDown={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDoubleClick={() => setLeftWidth(defaultWidth)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHoverY(e.clientY - r.top);
          }}
          onMouseLeave={() => setHoverY(null)}
          className={cn(
            'group absolute -left-1 top-0 z-10 h-full w-2 cursor-col-resize select-none',
            'focus-visible:outline-none',
          )}
        >
          {/* The always-visible 1px line, goes primary-tinted on hover / drag. */}
          <span
            aria-hidden
            className={cn(
              'absolute left-1 top-0 h-full w-px transition-colors duration-150',
              dragging ? 'bg-primary' : 'bg-border group-hover:bg-primary/40',
            )}
          />
          {/* Cursor-tracking pill handle. Only X stays centered on the line;
              Y chases the mouse — same UX as Notion / Linear's sidebar handle. */}
          {hoverY !== null && (
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute h-10 w-1 rounded-full transition-all duration-150',
                dragging ? 'scale-y-110 bg-primary' : 'bg-primary/65',
              )}
              style={{
                left: '50%',
                top: `${Math.max(4, hoverY - 20)}px`,
                transform: 'translateX(-50%)',
              }}
            />
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-1">{right}</div>
    </div>
  );
}

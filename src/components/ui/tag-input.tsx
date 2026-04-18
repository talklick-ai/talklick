import { X } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

/**
 * Chip-style tag input. Behaviours:
 *   - `Enter`, `,`, or `Tab` commits the current draft as a tag.
 *   - `Backspace` on an empty draft removes the last tag.
 *   - Duplicates are silently ignored.
 *   - Clicking anywhere in the field focuses the inner input — chips
 *     aren't buttons, so the whole surface acts as one input.
 *   - Optional `suggestions` become one-click adders above the chips.
 *
 * Controlled component: parent owns `value` (the current tag list) and
 * `onChange` receives the new list on every mutation.
 */
interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  /** Preset tags rendered as one-click pills below the field. */
  suggestions?: readonly string[];
  placeholder?: string;
  /** Normalized — defaults to lowercase trim; pass identity to opt out. */
  normalize?: (raw: string) => string;
  /** Upper bound on tags; Enter is a no-op once reached. */
  max?: number;
  /** Reject tag by returning a string (error), or null / undefined to accept. */
  validate?: (tag: string) => string | null | undefined;
  id?: string;
  className?: string;
  'aria-describedby'?: string;
}

const DEFAULT_NORMALIZE = (raw: string) => raw.trim().toLowerCase();

export function TagInput({
  value,
  onChange,
  suggestions,
  placeholder,
  normalize = DEFAULT_NORMALIZE,
  max,
  validate,
  id,
  className,
  'aria-describedby': ariaDescribedby,
}: Props) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  function add(raw: string) {
    const tag = normalize(raw);
    if (!tag) return;
    if (value.includes(tag)) {
      setDraft('');
      return;
    }
    if (max !== undefined && value.length >= max) return;
    const vError = validate?.(tag);
    if (vError) {
      setError(vError);
      return;
    }
    setError(null);
    onChange([...value, tag]);
    setDraft('');
  }

  function remove(tag: string) {
    onChange(value.filter((t) => t !== tag));
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add(draft);
    } else if (e.key === 'Backspace' && draft.length === 0 && value.length > 0) {
      e.preventDefault();
      onChange(value.slice(0, -1));
    } else if (e.key === 'Tab' && draft.length > 0) {
      e.preventDefault();
      add(draft);
    }
  }

  const availableSuggestions = suggestions?.filter((s) => !value.includes(s)) ?? [];

  return (
    <div className={cn('space-y-2', className)}>
      <button
        type="button"
        className={cn(
          'flex w-full flex-wrap items-center gap-1.5 rounded-md border bg-card px-2 py-1.5 text-left',
          'min-h-[2.5rem] focus-within:ring-2 focus-within:ring-ring',
          error && 'border-destructive/60',
        )}
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary-soft px-2 py-0.5 text-xs text-primary"
          >
            {tag}
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              onClick={(e) => {
                e.stopPropagation();
                remove(tag);
              }}
              className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-primary/15"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            if (draft.length > 0) add(draft);
          }}
          placeholder={value.length === 0 ? (placeholder ?? t('common.addTag')) : ''}
          aria-describedby={ariaDescribedby}
          className="flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground/60"
        />
      </button>
      {error && <p className="text-[11px] text-destructive">{error}</p>}
      {availableSuggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {availableSuggestions.map((s) => (
            <button
              type="button"
              key={s}
              onClick={() => add(s)}
              className={cn(
                'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px]',
                'bg-card text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground',
              )}
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

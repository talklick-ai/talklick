import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

/**
 * Compact copy-to-clipboard icon button. Shows a ✓ for ~1.2s after a
 * successful copy, then returns to the clipboard icon. Emits a toast on
 * explicit success or failure so the feedback is reachable even for
 * screen readers.
 *
 * Use `<CopyButton value={someId} />` wherever an id/token/handle might
 * need to travel to another app.
 */
interface Props {
  value: string;
  /** Accessible label; falls back to i18n `common.copy`. */
  label?: string;
  /** Size preset; matches our ghost-button heights. */
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  /** Shown in the toast on success; defaults to "Copied". */
  toastLabel?: string;
}

const SIZE_CLASS: Record<NonNullable<Props['size']>, string> = {
  xs: 'h-5 w-5',
  sm: 'h-7 w-7',
  md: 'h-8 w-8',
};

const ICON_CLASS: Record<NonNullable<Props['size']>, string> = {
  xs: 'h-3 w-3',
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
};

export function CopyButton({ value, label, size = 'sm', className, toastLabel }: Props) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(toastLabel ?? t('common.copied'));
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      toast.error(t('errors.generic'));
    }
  }

  const buttonLabel = label ?? t('common.copy');

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={buttonLabel}
          onClick={copy}
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground',
            'transition-colors hover:bg-accent hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            SIZE_CLASS[size],
            className,
          )}
        >
          {copied ? (
            <Check className={cn('text-emerald-500', ICON_CLASS[size])} />
          ) : (
            <Copy className={ICON_CLASS[size]} />
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent>{copied ? t('common.copied') : buttonLabel}</TooltipContent>
    </Tooltip>
  );
}

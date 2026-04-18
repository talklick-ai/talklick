import { EmojiPicker } from 'frimousse';
import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

/**
 * Emoji picker popover. Wraps `frimousse` — a headless primitive that
 * handles the heavy lifting (emoji data fetch, search, keyboard nav,
 * virtualized rendering) while we paint the chrome to match the rest of
 * the app. Slot children as the trigger, just like Radix; the only
 * contract is `onPick(glyph)` where `glyph` is the literal emoji
 * character ready to splice into a textarea.
 */
export function EmojiPickerPopover({
  children,
  onPick,
}: {
  children: ReactNode;
  onPick: (glyph: string) => void;
}) {
  const t = useT();
  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        className="w-[340px] p-0 overflow-hidden"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <EmojiPicker.Root
          className="isolate flex h-[360px] flex-col bg-popover text-popover-foreground"
          onEmojiSelect={({ emoji }) => onPick(emoji)}
          columns={8}
        >
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <EmojiPicker.Search
              placeholder={t('chat.emojiSearch')}
              className={cn(
                'h-7 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70',
              )}
            />
          </div>
          <EmojiPicker.Viewport className="relative flex-1 outline-hidden">
            <EmojiPicker.Loading className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
              {t('common.loading')}
            </EmojiPicker.Loading>
            <EmojiPicker.Empty className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
              {t('chat.emojiEmpty')}
            </EmojiPicker.Empty>
            <EmojiPicker.List
              className="select-none pb-2"
              components={{
                CategoryHeader: ({ category, ...props }) => (
                  <div
                    {...props}
                    className="bg-popover/95 px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80 backdrop-blur"
                  >
                    {category.label}
                  </div>
                ),
                Row: ({ children, ...props }) => (
                  <div {...props} className="scroll-my-1 px-1.5">
                    {children}
                  </div>
                ),
                Emoji: ({ emoji, ...props }) => (
                  <button
                    {...props}
                    className={cn(
                      'flex size-9 items-center justify-center rounded-md text-xl leading-none transition-colors',
                      emoji.isActive && 'bg-accent',
                    )}
                  >
                    {emoji.emoji}
                  </button>
                ),
              }}
            />
          </EmojiPicker.Viewport>
        </EmojiPicker.Root>
      </PopoverContent>
    </Popover>
  );
}

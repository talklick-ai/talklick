import { EmojiPicker } from 'frimousse';
import { Search } from 'lucide-react';
import { PopoverContent } from '@/components/ui/popover';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

/**
 * Emoji picker popover content. Consumers wrap with `<Popover>` + a
 * `<PopoverTrigger asChild>` around the desired button so composing with
 * other `asChild` triggers (Tooltip) works via a single chain of Slots —
 * layering `<Tooltip>` between `<PopoverTrigger asChild>` and a `<button>`
 * silently breaks click-to-open because `<Tooltip>` is a React provider,
 * not a Slot-compatible element.
 *
 *   <Popover>
 *     <Tooltip>
 *       <TooltipTrigger asChild>
 *         <PopoverTrigger asChild>
 *           <button>...</button>
 *         </PopoverTrigger>
 *       </TooltipTrigger>
 *       <TooltipContent>...</TooltipContent>
 *     </Tooltip>
 *     <EmojiPickerContent onPick={insertEmoji} />
 *   </Popover>
 */
export function EmojiPickerContent({ onPick }: { onPick: (glyph: string) => void }) {
  const t = useT();
  return (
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
        {/* `scrollbar-gutter: stable` reserves the scrollbar lane from the
            first paint, so frimousse's column-width measurement doesn't drop
            by ~15px the moment content overflows — that was surfacing as a
            phantom empty column on the right edge. */}
        <EmojiPicker.Viewport className="relative flex-1 outline-hidden [scrollbar-gutter:stable]">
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
              // Row is full-bleed — frimousse's column math works off the
              // viewport width directly, so adding horizontal padding here
              // would steal from the cell budget and misalign with the
              // category header's own indent.
              Row: ({ children, ...props }) => (
                <div {...props} className="scroll-my-1">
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
  );
}

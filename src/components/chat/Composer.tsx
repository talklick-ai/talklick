import { MESSAGE_TEXT_MAX_LENGTH } from '@shared';
import { ImagePlus, Loader2, Send, Smile } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmojiPickerContent } from '@/components/chat/EmojiPickerPopover';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

/** Shared button styling for every icon in the composer toolbar — keeps
 *  the emoji popover trigger and the attach button visually identical. */
const TOOLBAR_BUTTON_CLASS =
  'inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground';

/**
 * Message composer — WeChat desktop layout.
 *
 *   ┌─────────────────────────────────────────────────┐
 *   │ 😊  📎                                          │  ← actions row
 *   ├─────────────────────────────────────────────────┤
 *   │ Type a message…                                 │
 *   │                                                 │  ← text area (auto-grow)
 *   │                                          Send → │  ← send sits bottom-right
 *   └─────────────────────────────────────────────────┘
 *
 * Keeping attach / emoji above the text input (instead of inline next to
 * the input like most web chat UIs) gives the textarea the full width and
 * visually commits to a "compose area" box with two zones, which matches
 * WeChat / Slack / Teams desktop patterns.
 */

export interface OutgoingTextMessage {
  type: 'message.text';
  payload: { content: string; formatting: 'plain' };
}
export interface OutgoingImageMessage {
  type: 'message.image';
  payload: {
    image_url: string;
    thumbnail_url: string;
    width: number;
    height: number;
    caption?: string;
  };
}
export type OutgoingMessage = OutgoingTextMessage | OutgoingImageMessage;

interface UploadResponse {
  key: string;
  url: string;
  content_type: string;
  size: number;
}

export function Composer({
  onSend,
  disabled,
}: {
  onSend: (msg: OutgoingMessage) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const [content, setContent] = useState('');
  const [uploading, setUploading] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function submit() {
    const trimmed = content.trim();
    if (!trimmed || disabled) return;
    onSend({ type: 'message.text', payload: { content: trimmed, formatting: 'plain' } });
    setContent('');
    if (textRef.current) {
      textRef.current.style.height = 'auto';
      textRef.current.focus();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  function autoResize(el: HTMLTextAreaElement) {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }

  /** Insert an emoji at the current caret (or append if the textarea isn't
   *  focused). Keeps focus on the textarea so users can pick one → type
   *  → pick another without a detour through the mouse. */
  function insertEmoji(glyph: string) {
    const el = textRef.current;
    if (!el) {
      setContent((c) => c + glyph);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = content.slice(0, start) + glyph + content.slice(end);
    setContent(next);
    // Defer cursor positioning until React flushes the new value; otherwise
    // we'd set the range against the stale pre-insert string.
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + glyph.length;
      el.setSelectionRange(pos, pos);
      autoResize(el);
    });
  }

  async function handleImage(file: File) {
    setUploading(true);
    try {
      const bitmap = await createImageBitmap(file);
      const width = bitmap.width;
      const height = bitmap.height;
      bitmap.close();

      const upload = await apiFetch<UploadResponse>('/v1/uploads/image', {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      });

      onSend({
        type: 'message.image',
        payload: {
          image_url: upload.url,
          thumbnail_url: upload.url,
          width,
          height,
          ...(content.trim() ? { caption: content.trim() } : {}),
        },
      });
      setContent('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('errors.generic'));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const empty = content.trim().length === 0;
  const busy = disabled || uploading;

  return (
    <div className="border-t bg-card/40">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleImage(file);
        }}
      />

      {/* Actions row — sits visually above the text area, separated by a
          hairline so the composer feels like a single bordered block with
          two zones rather than a toolbar stacked on top of an input. */}
      <div className="flex h-10 shrink-0 items-center gap-1 px-3">
        <Popover>
          <Tooltip>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={t('chat.actions.emoji')}
                  className={TOOLBAR_BUTTON_CLASS}
                >
                  <Smile className="h-4 w-4" />
                </button>
              </PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent>{t('chat.actions.emoji')}</TooltipContent>
          </Tooltip>
          <EmojiPickerContent onPick={insertEmoji} />
        </Popover>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              aria-label={t('chat.attachImage')}
              className={TOOLBAR_BUTTON_CLASS}
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="h-4 w-4" />
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent>{t('chat.attachImage')}</TooltipContent>
        </Tooltip>
      </div>

      {/* Text zone — auto-grows up to ~9 lines. Send button is a pinned
          floating-style button in the bottom-right corner so it doesn't
          compete with typing rhythm. */}
      <div className="relative px-3 pb-3">
        <textarea
          ref={textRef}
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            autoResize(e.currentTarget);
          }}
          onKeyDown={onKeyDown}
          placeholder={t('chat.placeholder')}
          maxLength={MESSAGE_TEXT_MAX_LENGTH}
          rows={3}
          className={cn(
            'block w-full resize-none bg-transparent text-sm leading-relaxed outline-none',
            'min-h-[72px] max-h-[180px] placeholder:text-muted-foreground/70',
          )}
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || empty}
          aria-label={t('chat.send')}
          className={cn(
            'absolute bottom-3 right-3 inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium shadow-xs transition-all',
            empty || busy
              ? 'bg-muted text-muted-foreground'
              : 'bg-primary text-primary-foreground hover:bg-primary/90',
          )}
        >
          <Send className="h-3.5 w-3.5" />
          {t('chat.send')}
        </button>
      </div>

      <div className="border-t px-4 py-1.5 text-[10px] text-muted-foreground/70">
        {t('chat.composerHint')}
      </div>
    </div>
  );
}

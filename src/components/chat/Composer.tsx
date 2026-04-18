import { MESSAGE_TEXT_MAX_LENGTH } from '@shared';
import { ImagePlus, Loader2, Scissors, Send, Smile } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * Message composer — WeChat desktop layout.
 *
 *   ┌─────────────────────────────────────────────────┐
 *   │ 😊  📎  ✂️                                 ⋯   │  ← actions row
 *   ├─────────────────────────────────────────────────┤
 *   │ Type a message…                                 │
 *   │                                                 │  ← text area (auto-grow)
 *   │                                          Send → │  ← send sits bottom-right
 *   └─────────────────────────────────────────────────┘
 *
 * Keeping attach / emoji / cut above the text input (instead of inline
 * next to the input like most web chat UIs) gives the textarea the full
 * width and visually commits to a "compose area" box with two zones, which
 * matches WeChat / Slack / Teams desktop patterns.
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
        <ComposerAction label={t('chat.actions.emoji')} icon={Smile} disabled hint="Soon" />
        <ComposerAction
          label={t('chat.attachImage')}
          icon={uploading ? Loader2 : ImagePlus}
          iconClassName={uploading ? 'animate-spin' : undefined}
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        />
        <ComposerAction label={t('chat.actions.clip')} icon={Scissors} disabled hint="Soon" />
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

function ComposerAction({
  label,
  icon: Icon,
  iconClassName,
  hint,
  disabled,
  onClick,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  hint?: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          className={cn(
            'inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors',
            disabled ? 'cursor-not-allowed opacity-50' : 'hover:bg-accent hover:text-foreground',
          )}
        >
          <Icon className={cn('h-4 w-4', iconClassName)} />
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {hint && <span className="ml-1 text-muted-foreground/70">· {hint}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

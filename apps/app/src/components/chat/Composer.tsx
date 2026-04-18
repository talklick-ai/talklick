import { MESSAGE_TEXT_MAX_LENGTH } from '@talklick/shared';
import { ImagePlus, Loader2, Send } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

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
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }

  async function handleImage(file: File) {
    setUploading(true);
    try {
      // Read dimensions client-side so the server doesn't have to decode.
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
    <div className="border-t bg-card/40 px-3 py-3">
      <div
        className={cn(
          'flex items-end gap-2 rounded-xl border bg-background px-3 py-2 shadow-xs',
          'transition-[border-color,box-shadow] duration-[var(--duration)] ease-[var(--ease-out)]',
          'focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30',
        )}
      >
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
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              disabled={busy}
              aria-label={t('chat.attachImage')}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="h-4 w-4" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('chat.attachImage')}</TooltipContent>
        </Tooltip>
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
          rows={1}
          className="max-h-[200px] flex-1 resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground/70"
        />
        <Button
          size="icon-sm"
          onClick={submit}
          disabled={busy || empty}
          aria-label={t('chat.send')}
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="mt-1 px-1 text-[10px] text-muted-foreground/70">
        Enter to send · Shift + Enter for newline · attach images up to 10 MB
      </div>
    </div>
  );
}

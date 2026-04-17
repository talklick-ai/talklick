import { MESSAGE_TEXT_MAX_LENGTH } from '@talklick/shared';
import { Send } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

export function Composer({
  onSend,
  disabled,
}: {
  onSend: (content: string) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const [content, setContent] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  function submit() {
    const trimmed = content.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setContent('');
    if (ref.current) {
      ref.current.style.height = 'auto';
      ref.current.focus();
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

  const empty = content.trim().length === 0;

  return (
    <div className="border-t bg-card/40 px-3 py-3">
      <div
        className={cn(
          'flex items-end gap-2 rounded-xl border bg-background px-3 py-2 shadow-xs',
          'transition-[border-color,box-shadow] duration-[var(--duration)] ease-[var(--ease-out)]',
          'focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30',
        )}
      >
        <textarea
          ref={ref}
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
          disabled={disabled || empty}
          aria-label={t('chat.send')}
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="mt-1 px-1 text-[10px] text-muted-foreground/70">
        Enter to send · Shift + Enter for newline
      </div>
    </div>
  );
}

import { useRef, useState, type KeyboardEvent } from 'react';
import { Send } from 'lucide-react';
import { MESSAGE_TEXT_MAX_LENGTH } from '@talklick/shared';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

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
    ref.current?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="border-t p-3">
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('chat.placeholder')}
          maxLength={MESSAGE_TEXT_MAX_LENGTH}
          rows={1}
          className="min-h-[40px] flex-1 resize-none rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        <Button size="icon" onClick={submit} disabled={disabled || !content.trim()}>
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

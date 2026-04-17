import { MessageSquare } from 'lucide-react';
import { useT } from '@/i18n';

export function ChatEmptyState() {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
      <div className="relative mb-5 flex h-16 w-16 items-center justify-center">
        <span aria-hidden className="absolute inset-0 rounded-2xl bg-primary-soft blur-md" />
        <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft">
          <MessageSquare className="h-5 w-5 text-primary" />
        </span>
      </div>
      <h2 className="mb-1.5 text-lg font-semibold tracking-tight">{t('chat.newConversation')}</h2>
      <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
        Select a conversation from the list, or start a new one from the discover page.
      </p>
    </div>
  );
}

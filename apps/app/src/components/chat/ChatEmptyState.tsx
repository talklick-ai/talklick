import { MessageSquare } from 'lucide-react';
import { useT } from '@/i18n';

export function ChatEmptyState() {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <MessageSquare className="mb-4 h-12 w-12 text-muted-foreground/50" />
      <h2 className="mb-1 text-lg font-medium">{t('chat.newConversation')}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        Select a conversation from the list, or start a new one from the discover page.
      </p>
    </div>
  );
}

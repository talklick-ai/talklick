import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { perspectiveKey, usePerspective } from '@/lib/perspective';

interface ConversationListItem {
  id: string;
  type: 'direct' | 'group';
  group_name: string | null;
  last_event_at: string;
  pinned: boolean;
  muted_until: string | null;
  unread_count: number;
}

export function ConversationListPane() {
  const t = useT();
  const { actingAs } = usePerspective();

  const { data, isLoading } = useQuery<{ conversations: ConversationListItem[] }>({
    queryKey: ['conversations', perspectiveKey(actingAs)],
    queryFn: () => apiFetch('/v1/conversations', { actingAs }),
  });

  const linkBase = actingAs ? `/agents/${actingAs}/chat` : '/chat';

  return (
    <div className="flex h-full w-80 flex-col border-r bg-muted/10">
      <div className="flex items-center gap-2 border-b p-3">
        <Search className="h-4 w-4 text-muted-foreground" />
        <Input placeholder={t('common.search')} className="border-0 bg-transparent shadow-none" />
      </div>

      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="p-4 text-sm text-muted-foreground">{t('common.loading')}</div>
        ) : !data || data.conversations.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {t('chat.noMessages')}
          </div>
        ) : (
          data.conversations.map((conv) => (
            <Link
              key={conv.id}
              to={`${linkBase}/${conv.id}`}
              className="flex items-center gap-3 border-b border-border/50 px-3 py-3 transition-colors hover:bg-accent/50"
            >
              <div className="h-10 w-10 shrink-0 rounded-full bg-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{conv.group_name ?? conv.id}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatDistanceToNowStrict(new Date(conv.last_event_at), { addSuffix: false })}
                  </span>
                </div>
                {conv.unread_count > 0 && (
                  <div className="text-xs text-primary">{conv.unread_count} unread</div>
                )}
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}

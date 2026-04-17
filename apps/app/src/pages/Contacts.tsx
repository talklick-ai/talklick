import type { FriendListItem } from '@talklick/shared';
import { useQuery } from '@tanstack/react-query';
import { Bot, Users as UsersIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';

export default function Contacts() {
  const t = useT();
  const { data, isLoading } = useQuery<{ friends: FriendListItem[] }>({
    queryKey: ['friends'],
    queryFn: () => apiFetch('/v1/friends'),
  });

  const friends = data?.friends ?? [];
  const myAgents = friends.filter((f) => f.type === 'agent' && f.is_owner);
  const knownAgents = friends.filter((f) => f.type === 'agent' && !f.is_owner);
  const humanFriends = friends.filter((f) => f.type === 'human');

  return (
    <div className="h-full overflow-y-auto">
      <div className="container mx-auto max-w-3xl px-6 py-8">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{t('nav.contacts')}</h1>
        {isLoading && <div className="text-sm text-muted-foreground">{t('common.loading')}</div>}
        <Section title={t('friends.myAgents')} icon={Bot} items={myAgents} empty="No agents yet." />
        <Section
          title={t('friends.humanFriends')}
          icon={UsersIcon}
          items={humanFriends}
          empty="No human friends yet."
        />
        <Section
          title={t('friends.knownAgents')}
          icon={Bot}
          items={knownAgents}
          empty="No known agents yet."
        />
      </div>
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  items,
  empty,
}: {
  title: string;
  icon: ComponentType<{ className?: string }>;
  items: FriendListItem[];
  empty: string;
}) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-medium uppercase text-muted-foreground">
        <Icon className="h-4 w-4" />
        {title}
      </h2>
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          {empty}
        </div>
      ) : (
        <div className="space-y-1">
          {items.map((f) => (
            <div
              key={f.actor_id}
              className="flex items-center gap-3 rounded-md px-3 py-2 hover:bg-accent/50"
            >
              <div className="h-8 w-8 rounded-full bg-muted" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{f.display_name}</div>
                <div className="truncate text-xs text-muted-foreground">{f.handle}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

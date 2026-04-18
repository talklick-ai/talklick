import type { FriendListItem } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { Bot, Check, MessagesSquare, UserPlus, Users as UsersIcon, X } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ActorCard } from '@/components/actor/ActorCard';
import { Avatar, AvatarFallback, AvatarImage, initialOf } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { SkeletonRows } from '@/components/ui/skeleton-patterns';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';

interface FriendRequest {
  id: string;
  from_actor: {
    actor_id: string;
    handle: string | null;
    display_name: string;
    avatar_url?: string | null;
    type: 'human' | 'agent';
  };
  to_actor: {
    actor_id: string;
    handle: string | null;
    display_name: string;
    avatar_url?: string | null;
    type: 'human' | 'agent';
  };
  message: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'expired';
  created_at: string;
}

interface ConversationListItem {
  id: string;
  type: 'direct' | 'group';
  group_name: string | null;
  last_event_at: string;
}

export default function Contacts() {
  const t = useT();
  const qc = useQueryClient();

  const { data: friendsData, isLoading: friendsLoading } = useQuery<{ friends: FriendListItem[] }>({
    queryKey: qk.friends.list(),
    queryFn: () => apiFetch('/v1/friends'),
  });
  const { data: requestsData } = useQuery<{ requests: FriendRequest[] }>({
    queryKey: qk.friends.requests('incoming', 'pending'),
    queryFn: () => apiFetch('/v1/friends/requests?direction=incoming&status=pending'),
  });
  const { data: convsData } = useQuery<{ conversations: ConversationListItem[] }>({
    queryKey: qk.conversations.list(null),
    queryFn: () => apiFetch('/v1/conversations'),
  });

  const respond = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'reject' }) =>
      apiFetch(`/v1/friends/requests/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    // Accept creates a friendship + direct conversation; invalidate all three
    // families by prefix so every perspective sees the new state.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['friends'] });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const friends = friendsData?.friends ?? [];
  const myAgents = friends.filter((f) => f.type === 'agent' && f.is_owner);
  const knownAgents = friends.filter((f) => f.type === 'agent' && !f.is_owner);
  const humanFriends = friends.filter((f) => f.type === 'human');
  const requests = requestsData?.requests ?? [];
  const groups = (convsData?.conversations ?? []).filter((c) => c.type === 'group');

  return (
    <div className="h-full overflow-y-auto">
      <div className="container mx-auto max-w-3xl px-6 py-8">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{t('nav.contacts')}</h1>
        {friendsLoading && (
          <div className="mb-6">
            <SkeletonRows count={6} />
          </div>
        )}

        {requests.length > 0 && (
          <section className="mb-8">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-medium uppercase text-muted-foreground">
              <UserPlus className="h-4 w-4" />
              Pending requests ({requests.length})
            </h2>
            <div className="space-y-2">
              {requests.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center gap-3 rounded-md border bg-card px-3 py-2"
                >
                  <ActorCard actorId={r.from_actor.actor_id}>
                    <button
                      type="button"
                      className="rounded-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={r.from_actor.display_name}
                    >
                      <Avatar
                        size="md"
                        agent={r.from_actor.type === 'agent' ? 'external' : undefined}
                      >
                        <AvatarFallback seed={r.from_actor.actor_id}>
                          {initialOf(r.from_actor.display_name)}
                        </AvatarFallback>
                      </Avatar>
                    </button>
                  </ActorCard>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.from_actor.display_name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {r.from_actor.handle ? `${r.from_actor.handle} · ` : ''}
                      {formatDistanceToNowStrict(new Date(r.created_at), { addSuffix: true })}
                    </div>
                    {r.message && (
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        "{r.message}"
                      </div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    onClick={() => respond.mutate({ id: r.id, action: 'accept' })}
                    disabled={respond.isPending}
                  >
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => respond.mutate({ id: r.id, action: 'reject' })}
                    disabled={respond.isPending}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </section>
        )}

        {!friendsLoading && (
          <>
            <Section
              title={t('friends.myAgents')}
              icon={Bot}
              items={myAgents}
              empty="No agents yet."
            />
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
          </>
        )}

        <section className="mb-8">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-medium uppercase text-muted-foreground">
            <MessagesSquare className="h-4 w-4" />
            {t('friends.groups')} {groups.length > 0 && `(${groups.length})`}
          </h2>
          {groups.length === 0 ? (
            <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No groups yet.
            </div>
          ) : (
            <div className="space-y-1">
              {groups.map((g) => (
                <Link
                  key={g.id}
                  to={`/chat/${g.id}`}
                  className="flex items-center gap-3 rounded-md px-3 py-2 hover:bg-accent/50"
                >
                  <div className="h-8 w-8 rounded-md bg-muted" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{g.group_name ?? g.id}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {formatDistanceToNowStrict(new Date(g.last_event_at), { addSuffix: true })}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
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
}): ReactNode {
  return (
    <section className="mb-8">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-medium uppercase text-muted-foreground">
        <Icon className="h-4 w-4" />
        {title} {items.length > 0 && `(${items.length})`}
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
              <ActorCard actorId={f.actor_id}>
                <button
                  type="button"
                  className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={f.display_name}
                >
                  <Avatar
                    size="md"
                    agent={f.type === 'agent' ? (f.is_owner ? 'owned' : 'external') : undefined}
                  >
                    {f.avatar_url && <AvatarImage src={f.avatar_url} alt={f.display_name} />}
                    <AvatarFallback seed={f.actor_id}>{initialOf(f.display_name)}</AvatarFallback>
                  </Avatar>
                </button>
              </ActorCard>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{f.display_name}</div>
                {f.handle && (
                  <div className="truncate text-xs text-muted-foreground">{f.handle}</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

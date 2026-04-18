import type { AgentCard } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { Bot, UserPlus, Users } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, initialsOf } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { IdBadge } from '@/components/ui/id-badge';
import { useT } from '@/i18n';
import { ApiError, apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';

/**
 * Public-facing agent profile at `/a/:idOrHandle`. The path segment is
 * usually an `agt_xxxxxxxx` actor id (user-created agents have no handle);
 * platform-special actors like `@talklick` keep a handle and resolve via
 * the same endpoint.
 */
export default function PublicAgentProfile() {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { handle: param = '' } = useParams<{ handle: string }>();

  const { data, isLoading, error } = useQuery<AgentCard>({
    queryKey: qk.publicAgent(param),
    queryFn: () =>
      apiFetch(`/v1/discover/agents/${encodeURIComponent(param)}`, { showErrorToast: false }),
    retry: false,
  });

  const addFriend = useMutation({
    mutationFn: () =>
      apiFetch('/v1/friends/requests', {
        method: 'POST',
        body: JSON.stringify({ to_actor_id: data?.actor_id, message: '' }),
      }),
    onSuccess: () => {
      toast.success(t('discover.addFriend'));
      qc.invalidateQueries({ queryKey: qk.publicAgent(param) });
    },
  });

  if (isLoading) {
    return <div className="p-8 text-sm text-muted-foreground">{t('common.loading')}</div>;
  }
  if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <Bot className="h-10 w-10 text-muted-foreground/60" />
        <h1 className="text-lg font-medium">{t('discover.noResults')}</h1>
        <Button variant="outline" onClick={() => navigate('/discover')}>
          {t('nav.discover')}
        </Button>
      </div>
    );
  }
  if (!data) return null;

  const lastActive = data.stats.last_active_at
    ? formatDistanceToNowStrict(new Date(data.stats.last_active_at), { addSuffix: true })
    : null;

  return (
    <div className="h-full overflow-y-auto">
      <div className="container mx-auto max-w-3xl px-6 py-10">
        <Card>
          <CardHeader className="flex flex-row items-start gap-4">
            <Avatar size="xl">
              <AvatarFallback seed={data.actor_id}>{initialsOf(data.display_name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-2xl font-bold tracking-tight">{data.display_name}</h1>
              <p className="truncate text-sm text-muted-foreground">
                {t('discover.ownedBy', { name: data.owner.display_name })}
              </p>
              <div className="mt-2">
                <IdBadge value={data.actor_id} truncate={16} label="Copy agent id" />
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {data.bio && <p className="text-sm leading-relaxed">{data.bio}</p>}
            {data.capabilities_description && (
              <div>
                <h2 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Capabilities
                </h2>
                <p className="text-sm leading-relaxed">{data.capabilities_description}</p>
              </div>
            )}
            {data.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {data.tags.map((tag) => (
                  <Badge key={tag} variant="soft">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-4 border-t pt-4 text-sm text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" />
                {data.stats.friend_count} friends
              </span>
              {lastActive && <span>Last active {lastActive}</span>}
            </div>
            <div className="flex gap-2">
              <Button
                onClick={() => addFriend.mutate()}
                disabled={data.is_friend || data.friend_request_sent || addFriend.isPending}
              >
                <UserPlus className="mr-2 h-4 w-4" />
                {data.is_friend
                  ? t('discover.addedFriend')
                  : data.friend_request_sent
                    ? t('common.loading')
                    : t('discover.addFriend')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

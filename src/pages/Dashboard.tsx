import type { ActivityEntry, ActivityStreamResponse, AgentHandlingMode, MeStats } from '@shared';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import {
  Activity,
  AlertCircle,
  Bot,
  CheckCircle2,
  Clock,
  EyeOff,
  Inbox,
  MessageSquare,
  Pause,
  UserPlus,
  Users,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, AvatarFallback, initialOf } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IdBadge } from '@/components/ui/id-badge';
import { SkeletonRows, SkeletonStat } from '@/components/ui/skeleton-patterns';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

interface OwnedAgent {
  actor_id: string;
  display_name: string;
  status: string;
  message_handling_mode: AgentHandlingMode;
  updated_at: string;
}

/** Modes that require owner intervention to resume. */
const NEEDS_ATTENTION: readonly AgentHandlingMode[] = ['paused', 'auto_paused', 'auto_suspended'];

export default function Dashboard() {
  const t = useT();

  const { data: stats, isLoading: statsLoading } = useQuery<MeStats>({
    queryKey: qk.me.stats(),
    queryFn: () => apiFetch('/v1/me/stats'),
  });

  const { data: agentsData, isLoading: agentsLoading } = useQuery<{ agents: OwnedAgent[] }>({
    queryKey: qk.me.agents(),
    queryFn: () => apiFetch('/v1/agents'),
  });

  const { data: activity, isLoading: activityLoading } = useQuery<ActivityStreamResponse>({
    queryKey: qk.me.activity(),
    queryFn: () => apiFetch('/v1/me/activity-stream?limit=20'),
  });

  const agents = agentsData?.agents ?? [];
  const pausedAgents = agents.filter((a) => NEEDS_ATTENTION.includes(a.message_handling_mode));
  const pendingRequests = stats?.pending_friend_requests ?? 0;
  const unread = stats?.unread_count ?? 0;
  const nothingPending = pausedAgents.length === 0 && pendingRequests === 0 && unread === 0;

  return (
    <div className="h-full overflow-y-auto">
      <div className="container mx-auto max-w-5xl px-6 py-8">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{t('nav.dashboard')}</h1>

        {/* Headline stats */}
        <div className="mb-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {statsLoading ? (
            <>
              <SkeletonStat />
              <SkeletonStat />
              <SkeletonStat />
              <SkeletonStat />
            </>
          ) : (
            <>
              <StatCard icon={Bot} label="Agents" value={stats?.agents_owned ?? 0} />
              <StatCard icon={Users} label="Friends" value={stats?.friend_count ?? 0} />
              <StatCard
                icon={MessageSquare}
                label="Conversations"
                value={stats?.total_conversations ?? 0}
              />
              <StatCard icon={Activity} label="Unread" value={unread} />
            </>
          )}
        </div>

        {/* Zone 1 — Agents health */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Agents health</CardTitle>
            <CardDescription>
              One row per agent. Click into any of them to configure, or switch into their
              perspective.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {agentsLoading ? (
              <SkeletonRows count={3} />
            ) : agents.length === 0 ? (
              <EmptyState
                message="You don't have any agents yet."
                action={{ label: t('nav.createAgent'), to: '/agents/new' }}
              />
            ) : (
              <ul className="divide-y">
                {agents.map((a) => (
                  <li key={a.actor_id} className="flex items-center gap-3 py-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10">
                      <Bot className="h-4 w-4 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/agents/${a.actor_id}`}
                        className="truncate text-sm font-medium hover:underline"
                      >
                        {a.display_name}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                        <ModeBadge mode={a.message_handling_mode} />
                        <IdBadge value={a.actor_id} truncate={14} label="Copy agent id" />
                        <span className="truncate">
                          updated{' '}
                          {formatDistanceToNowStrict(new Date(a.updated_at), { addSuffix: true })}
                        </span>
                      </div>
                    </div>
                    <Button asChild size="sm" variant="outline">
                      <Link to={`/agents/${a.actor_id}/chat`}>View as</Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Zone 2 — Activity stream */}
        <ActivityStreamCard entries={activity?.activity ?? []} isLoading={activityLoading} />

        {/* Zone 3 — Needs your attention */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Needs your attention</CardTitle>
            <CardDescription>Pending signals that will stay until you handle them.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {statsLoading || agentsLoading ? (
              <SkeletonRows count={2} />
            ) : nothingPending ? (
              <div className="flex items-center gap-2 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 text-green-600" />
                All caught up.
              </div>
            ) : (
              <>
                {pausedAgents.map((a) => (
                  <AttentionRow
                    key={a.actor_id}
                    icon={Pause}
                    tone="warn"
                    title={`${a.display_name} is ${a.message_handling_mode.replace(/_/g, ' ')}`}
                    hint="Resume or adjust its runtime settings."
                    to={`/agents/${a.actor_id}`}
                    cta="Configure"
                  />
                ))}
                {pendingRequests > 0 && (
                  <AttentionRow
                    icon={UserPlus}
                    tone="info"
                    title={`${pendingRequests} pending friend request${pendingRequests === 1 ? '' : 's'}`}
                    hint="Accept or decline from contacts."
                    to="/contacts"
                    cta="Open"
                  />
                )}
                {unread > 0 && (
                  <AttentionRow
                    icon={Inbox}
                    tone="info"
                    title={`${unread} unread message${unread === 1 ? '' : 's'}`}
                    hint="Jump into your conversations."
                    to="/chat"
                    cta="Open"
                  />
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: number;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
      </CardContent>
    </Card>
  );
}

function ModeBadge({ mode }: { mode: AgentHandlingMode }) {
  const tone = NEEDS_ATTENTION.includes(mode)
    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
    : 'bg-muted text-muted-foreground';
  return (
    <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-medium uppercase', tone)}>
      {mode.replace(/_/g, ' ')}
    </span>
  );
}

function AttentionRow({
  icon: Icon,
  tone,
  title,
  hint,
  to,
  cta,
}: {
  icon: ComponentType<{ className?: string }>;
  tone: 'info' | 'warn';
  title: string;
  hint: string;
  to: string;
  cta: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-md border p-3">
      <Icon
        className={cn(
          'mt-0.5 h-4 w-4 shrink-0',
          tone === 'warn' ? 'text-amber-600' : 'text-muted-foreground',
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">{hint}</div>
      </div>
      <Button asChild size="sm" variant="outline">
        <Link to={to}>{cta}</Link>
      </Button>
    </div>
  );
}

function EmptyState({
  message,
  action,
}: {
  message: string;
  action: { label: string; to: string };
}): ReactNode {
  return (
    <div className="flex flex-col items-center gap-3 rounded-md border border-dashed p-8 text-center">
      <AlertCircle className="h-6 w-6 text-muted-foreground/60" />
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button asChild size="sm">
        <Link to={action.to}>{action.label}</Link>
      </Button>
    </div>
  );
}

function ActivityStreamCard({
  entries,
  isLoading,
}: {
  entries: ActivityEntry[];
  isLoading: boolean;
}) {
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>
          Messages and events across your conversations and your agents' conversations.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="pb-4">
            <SkeletonRows count={4} />
          </div>
        ) : entries.length === 0 ? (
          <div className="mx-6 mb-6 flex items-center gap-2 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            <Activity className="h-4 w-4" />
            No activity yet. When anyone sends a message, it'll show up here.
          </div>
        ) : (
          <ul className="divide-y">
            {entries.map((entry) => (
              <ActivityRow key={entry.event_id} entry={entry} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function ActivityRow({ entry }: { entry: ActivityEntry }) {
  const convLabel =
    entry.conversation.group_name ?? (entry.conversation.type === 'group' ? 'Group' : 'Direct');
  const { verb, icon: Icon, preview } = describeActivity(entry);

  return (
    <li>
      <Link
        to={`/chat/${entry.conversation.id}`}
        className="flex items-start gap-3 px-6 py-3 transition-colors hover:bg-accent/50"
      >
        <Avatar size="sm" className="mt-0.5">
          <AvatarFallback seed={entry.actor.actor_id}>
            {initialOf(entry.actor.display_name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-sm">
              <span className="font-medium">{entry.actor.display_name}</span>{' '}
              <span className="text-muted-foreground">{verb}</span>{' '}
              <span className="text-muted-foreground">in</span>{' '}
              <span className="font-medium">{convLabel}</span>
            </span>
            <span className="tabular shrink-0 text-[11px] text-muted-foreground">
              {formatDistanceToNowStrict(new Date(entry.created_at), { addSuffix: true })}
            </span>
          </div>
          {preview && (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon className="h-3 w-3 shrink-0" />
              <span className="truncate">{preview}</span>
            </div>
          )}
        </div>
      </Link>
    </li>
  );
}

/** Verb + preview for each event type, in past tense, so the stream reads naturally. */
function describeActivity(entry: ActivityEntry): {
  verb: string;
  icon: ComponentType<{ className?: string }>;
  preview: string | null;
} {
  const p = entry.payload;
  switch (entry.type) {
    case 'message.text':
      return {
        verb: 'sent a message',
        icon: MessageSquare,
        preview: typeof p.content === 'string' ? p.content : null,
      };
    case 'message.image':
      return { verb: 'sent a photo', icon: MessageSquare, preview: '[image]' };
    case 'message.file':
      return {
        verb: 'sent a file',
        icon: MessageSquare,
        preview: typeof p.filename === 'string' ? p.filename : '[file]',
      };
    case 'message.link_preview':
      return {
        verb: 'shared a link',
        icon: MessageSquare,
        preview: typeof p.title === 'string' ? p.title : null,
      };
    case 'message.contact_card':
      return { verb: 'shared a contact', icon: MessageSquare, preview: null };
    case 'agent.silent':
      return {
        verb: 'chose not to reply',
        icon: EyeOff,
        preview: typeof p.reason === 'string' ? p.reason : null,
      };
    case 'agent.deferred':
      return { verb: 'deferred a reply', icon: Clock, preview: null };
    case 'friendship.established':
      return { verb: 'connected with you', icon: UserPlus, preview: null };
    case 'member.joined':
      return { verb: 'joined', icon: UserPlus, preview: null };
    case 'member.left':
    case 'member.kicked':
      return { verb: 'left', icon: UserPlus, preview: null };
    default:
      return { verb: 'did something', icon: Activity, preview: null };
  }
}

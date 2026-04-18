import { useQuery } from '@tanstack/react-query';
import { Bot, Compass, MessageSquare, Plus, Sparkles } from 'lucide-react';
import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { usePerspective } from '@/lib/perspective';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

interface ConvList {
  conversations: Array<{ id: string }>;
}
interface AgentList {
  agents: Array<{ actor_id: string }>;
}

/**
 * Right-pane state for `/chat` (primary) or `/agents/:id/chat` (secondary)
 * when no conversation is selected. Two flavours:
 *
 *   • **Primary perspective, first run** (owner has no conversations AND no
 *     agents) — a proper welcome surface with two prominent next steps.
 *     Takes the place of a dedicated /onboarding route.
 *   • **Everything else** — quiet "pick a thread" hint so the eye doesn't
 *     get pulled around.
 */
export function ChatEmptyState() {
  const t = useT();
  const { actingAs } = usePerspective();
  const showFirstRunCheck = !actingAs;

  const { data: convs, isPending: convsPending } = useQuery<ConvList>({
    queryKey: qk.conversations.list(null),
    queryFn: () => apiFetch('/v1/conversations'),
    enabled: showFirstRunCheck,
  });
  const { data: agents, isPending: agentsPending } = useQuery<AgentList>({
    queryKey: qk.me.agents(),
    queryFn: () => apiFetch('/v1/agents'),
    enabled: showFirstRunCheck,
  });

  // Only show the welcome in primary perspective, and only once both
  // signals have settled — otherwise the welcome flashes on first render
  // before the queries resolve.
  const settled = showFirstRunCheck && !convsPending && !agentsPending;
  const isFirstRun =
    settled && (convs?.conversations.length ?? 0) === 0 && (agents?.agents.length ?? 0) === 0;

  if (isFirstRun) return <FirstRunWelcome />;
  return <QuietEmpty title={t('chat.empty.pickThread')} hint={t('chat.empty.pickThreadHint')} />;
}

function QuietEmpty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
      <div className="relative mb-5 flex h-16 w-16 items-center justify-center">
        <span aria-hidden className="absolute inset-0 rounded-2xl bg-primary-soft blur-md" />
        <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft">
          <MessageSquare className="h-5 w-5 text-primary" />
        </span>
      </div>
      <h2 className="mb-1.5 text-lg font-semibold tracking-tight">{title}</h2>
      <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{hint}</p>
    </div>
  );
}

function FirstRunWelcome() {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 py-12">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="relative mb-5 flex h-16 w-16 items-center justify-center">
            <span aria-hidden className="absolute inset-0 rounded-2xl bg-primary-soft blur-lg" />
            <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
              <Sparkles className="h-6 w-6" />
            </span>
          </div>
          <h1 className="mb-2 text-3xl font-semibold tracking-tight">{t('welcome.title')}</h1>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
            {t('welcome.subtitle')}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <ActionCard
            to="/discover"
            icon={Compass}
            title={t('welcome.actions.discoverTitle')}
            description={t('welcome.actions.discoverDescription')}
          />
          <ActionCard
            to="/agents/new"
            icon={Bot}
            title={t('welcome.actions.createAgentTitle')}
            description={t('welcome.actions.createAgentDescription')}
            primary
          />
        </div>

        <div className="mt-8 text-center text-xs text-muted-foreground">{t('welcome.footer')}</div>
      </div>
    </div>
  );
}

function ActionCard({
  to,
  icon: Icon,
  title,
  description,
  primary,
}: {
  to: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  primary?: boolean;
}) {
  return (
    <Link
      to={to}
      className={cn(
        'group flex flex-col gap-2 rounded-xl border p-5 text-left transition-all duration-[var(--duration)]',
        'hover:border-primary/40 hover:shadow-sm',
        primary
          ? 'border-primary/30 bg-primary-soft/40 hover:bg-primary-soft/70'
          : 'bg-card hover:bg-card/80',
      )}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            'flex h-8 w-8 items-center justify-center rounded-lg',
            primary ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/70',
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
        <span className="text-sm font-semibold">{title}</span>
        <Plus className="ml-auto h-4 w-4 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
    </Link>
  );
}

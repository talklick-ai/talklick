import type { MeResponse } from '@shared';
import { useQuery } from '@tanstack/react-query';
import {
  Command,
  Compass,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Settings as SettingsIcon,
  Users,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Avatar, AvatarFallback, AvatarImage, initialsOf } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { usePerspective } from '@/lib/perspective';
import { qk } from '@/lib/query-keys';
import { cn, isMac } from '@/lib/utils';
import { useCommandPalette } from './CommandPalette';
import { ConnectionBanner } from './ConnectionBanner';
import { PerspectiveBanner } from './PerspectiveBanner';

/**
 * Owner sidebar agent row. Only the fields the shell renders — a subset of
 * `/v1/agents`'s payload.
 */
export interface SidebarAgent {
  actor_id: string;
  /** Always null for user-created agents — they're addressed by `actor_id`. */
  handle: string | null;
  display_name: string;
  avatar_url: string | null;
}

/**
 * Authenticated app layout. The sidebar is the **perspective switcher**:
 *
 *   - "My conversations" — the owner's primary perspective.
 *   - Each owned agent → the owner's secondary perspective on that agent.
 *   - Plus global sections (Discover / Contacts / Dashboard / Settings).
 *
 * Active perspective is derived from the URL (`/agents/:agentId/chat`),
 * not from local state — refresh + deep-link work out of the box.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { actingAs } = usePerspective();
  const t = useT();

  const { data: me } = useQuery<MeResponse>({
    queryKey: qk.me.self(),
    queryFn: () => apiFetch('/v1/me'),
  });

  const { data: agentsData } = useQuery<{ agents: SidebarAgent[] }>({
    queryKey: qk.me.agents(),
    queryFn: () => apiFetch('/v1/agents'),
  });

  const agents = agentsData?.agents ?? [];
  const activeAgent = actingAs ? agents.find((a) => a.actor_id === actingAs) : null;
  const meHandle = me?.handle ?? '';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <aside className="flex w-64 shrink-0 flex-col border-r bg-card/50 backdrop-blur">
        <header className="flex items-center gap-3 border-b px-4 py-3.5">
          <Avatar size="sm">
            {me?.avatar_url ? <AvatarImage src={me.avatar_url} alt={me.display_name} /> : null}
            <AvatarFallback seed={meHandle || 'me'}>
              {initialsOf(me?.display_name ?? meHandle ?? '?')}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium leading-tight">
              {me?.display_name ?? '…'}
            </div>
            <div className="truncate text-xs text-muted-foreground">{meHandle}</div>
          </div>
        </header>

        <div className="px-3 pt-3">
          <CommandPalettePill />
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
          <NavItem
            to="/chat"
            icon={MessageSquare}
            active={!actingAs && pathname.startsWith('/chat')}
          >
            {t('nav.myConversations')}
          </NavItem>

          <SectionLabel className="mt-5">{t('nav.myAgents')}</SectionLabel>
          {agents.map((a) => (
            <AgentNavItem key={a.actor_id} agent={a} active={actingAs === a.actor_id} />
          ))}
          <NavItem to="/agents/new" icon={Plus} active={pathname === '/agents/new'} muted>
            {t('nav.createAgent')}
          </NavItem>

          <Separator className="my-3" />

          <NavItem to="/discover" icon={Compass} active={pathname.startsWith('/discover')}>
            {t('nav.discover')}
          </NavItem>
          <NavItem to="/contacts" icon={Users} active={pathname.startsWith('/contacts')}>
            {t('nav.contacts')}
          </NavItem>
          <NavItem
            to="/dashboard"
            icon={LayoutDashboard}
            active={pathname.startsWith('/dashboard')}
          >
            {t('nav.dashboard')}
          </NavItem>
          <NavItem to="/settings" icon={SettingsIcon} active={pathname.startsWith('/settings')}>
            {t('nav.settings')}
          </NavItem>
        </nav>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <ConnectionBanner />
        {activeAgent && <PerspectiveBanner agent={activeAgent} />}
        <div className="flex-1 overflow-hidden">{children}</div>
      </main>
    </div>
  );
}

function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'px-2 pb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground/80',
        className,
      )}
    >
      {children}
    </div>
  );
}

function NavItem({
  to,
  icon: Icon,
  active,
  muted,
  children,
}: {
  to: string;
  icon: ComponentType<{ className?: string }>;
  active: boolean;
  muted?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={cn(
        'group relative flex items-center gap-3 rounded-md px-2 py-1.5 text-sm transition-colors duration-[var(--duration-fast)]',
        active
          ? 'bg-primary-soft text-primary'
          : muted
            ? 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
            : 'text-foreground/85 hover:bg-accent/60 hover:text-foreground',
      )}
    >
      {active && (
        <span aria-hidden className="absolute inset-y-1 left-0 w-0.5 rounded-r-full bg-primary" />
      )}
      <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : '')} />
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </Link>
  );
}

function CommandPalettePill() {
  const { open } = useCommandPalette();
  const t = useT();
  return (
    <button
      type="button"
      onClick={open}
      className={cn(
        'group flex w-full items-center gap-2 rounded-md border bg-background/60 px-2.5 py-1.5 text-xs',
        'text-muted-foreground shadow-xs transition-colors hover:border-foreground/15 hover:text-foreground',
      )}
    >
      <Command className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1 text-left">{t('palette.trigger')}</span>
      <kbd className="tabular inline-flex h-4 items-center rounded border bg-card px-1 text-[10px] font-medium text-muted-foreground/80">
        {isMac ? '⌘K' : 'Ctrl K'}
      </kbd>
    </button>
  );
}

function AgentNavItem({ agent, active }: { agent: SidebarAgent; active: boolean }) {
  return (
    <Link
      to={`/agents/${agent.actor_id}/chat`}
      className={cn(
        'group relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors duration-[var(--duration-fast)]',
        active
          ? 'bg-primary-soft text-primary'
          : 'text-foreground/85 hover:bg-accent/60 hover:text-foreground',
      )}
    >
      {active && (
        <span aria-hidden className="absolute inset-y-1 left-0 w-0.5 rounded-r-full bg-primary" />
      )}
      <Avatar size="xs">
        {agent.avatar_url ? <AvatarImage src={agent.avatar_url} alt={agent.display_name} /> : null}
        <AvatarFallback seed={agent.actor_id}>{initialsOf(agent.display_name)}</AvatarFallback>
      </Avatar>
      <span className="min-w-0 flex-1 truncate">{agent.display_name}</span>
    </Link>
  );
}

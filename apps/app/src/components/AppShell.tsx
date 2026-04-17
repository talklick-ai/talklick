import type { MeResponse } from '@talklick/shared';
import { useQuery } from '@tanstack/react-query';
import {
  Bot,
  Compass,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Settings as SettingsIcon,
  Users,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { usePerspective } from '@/lib/perspective';
import { cn } from '@/lib/utils';
import { PerspectiveBanner } from './PerspectiveBanner';

/**
 * Owner sidebar agent row. Only the fields the shell actually renders — a
 * subset of `/v1/agents`'s payload.
 */
export interface SidebarAgent {
  actor_id: string;
  handle: string;
  display_name: string;
}

/**
 * Authenticated app layout. The sidebar is the **perspective switcher**:
 *
 *   - "My conversations" — the owner's primary perspective.
 *   - Each owned agent → the owner's secondary perspective on that agent.
 *   - Plus global sections (Discover / Contacts / Dashboard / Settings).
 *
 * Which perspective is active is derived from the URL (`/agents/:agentId/chat`),
 * not from local state — so refresh and deep-link work out of the box.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { actingAs } = usePerspective();
  const t = useT();

  const { data: me } = useQuery<MeResponse>({
    queryKey: ['me'],
    queryFn: () => apiFetch('/v1/me'),
  });

  const { data: agentsData } = useQuery<{ agents: SidebarAgent[] }>({
    queryKey: ['my-agents'],
    queryFn: () => apiFetch('/v1/agents'),
  });

  const agents = agentsData?.agents ?? [];
  const activeAgent = actingAs ? agents.find((a) => a.actor_id === actingAs) : null;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background">
      <aside className="flex w-64 flex-col border-r bg-muted/20">
        <header className="flex items-center gap-3 border-b px-4 py-3">
          <div className="h-8 w-8 shrink-0 rounded-full bg-primary/10" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{me?.display_name ?? '…'}</div>
            <div className="truncate text-xs text-muted-foreground">{me?.handle ?? ''}</div>
          </div>
        </header>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
          <NavItem
            to="/chat"
            icon={MessageSquare}
            active={!actingAs && pathname.startsWith('/chat')}
          >
            {t('nav.myConversations')}
          </NavItem>

          <div className="pt-4">
            <div className="px-2 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('nav.myAgents')}
            </div>
            {agents.map((a) => (
              <NavItem
                key={a.actor_id}
                to={`/agents/${a.actor_id}/chat`}
                icon={Bot}
                active={actingAs === a.actor_id}
              >
                <span className="truncate">{a.handle}</span>
              </NavItem>
            ))}
            <NavItem to="/agents/new" icon={Plus} active={pathname === '/agents/new'} muted>
              {t('nav.createAgent')}
            </NavItem>
          </div>

          <div className="mt-4 space-y-0.5 border-t pt-2">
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
          </div>
        </nav>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {activeAgent && <PerspectiveBanner agent={activeAgent} />}
        <div className="flex-1 overflow-hidden">{children}</div>
      </main>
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
        'flex items-center gap-3 rounded-md px-2 py-1.5 text-sm transition-colors',
        active
          ? 'bg-accent text-accent-foreground'
          : muted
            ? 'text-muted-foreground hover:bg-accent/40 hover:text-foreground'
            : 'hover:bg-accent/50',
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </Link>
  );
}

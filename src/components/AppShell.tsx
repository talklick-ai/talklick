import type { MeResponse } from '@shared';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronUp,
  Compass,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Settings as SettingsIcon,
  User,
  Users,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback, AvatarImage, initialOf } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { authClient } from '@/lib/auth';
import { usePerspective } from '@/lib/perspective';
import { qk } from '@/lib/query-keys';
import { cn, isMac } from '@/lib/utils';
import { useCommandPalette } from './CommandPalette';
import { ConnectionBanner } from './ConnectionBanner';
import { PerspectiveBanner } from './PerspectiveBanner';

export interface SidebarAgent {
  actor_id: string;
  handle: string | null;
  display_name: string;
  avatar_url: string | null;
}

/**
 * Authenticated app layout. Rail sidebar + main content, in-flow flex row:
 *
 *   ┌──────┬───────────────────────────────┐
 *   │ 64px │ main (flex-1)                 │
 *   └──────┴───────────────────────────────┘
 *
 * The rail is a real flex sibling of `<main>`, not an overlay. Hovering
 * it expands 64 → 240px and, crucially, compresses the main area by the
 * same amount — same physical model as the Apple-RAG reference, Linear,
 * Notion, etc. Keeping it in-flow avoids the absolute-positioning hack of
 * a "placeholder div" and lets the main's ResizableSplit math stay simple.
 *
 * Collapsed visuals are handled purely via `group-hover/rail` +
 * `group-has-[[data-state=open]]/rail:` variants — every row is centered
 * with no gap/padding when narrow, then springs to `justify-start gap-3`
 * with labels fading in. A Radix menu opened from the rail keeps it
 * expanded (the `data-state=open` check) so the pane doesn't snap shut
 * mid-interaction.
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

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <aside
        aria-label="Primary navigation"
        className={cn(
          'group/rail relative z-20 flex w-16 shrink-0 flex-col overflow-hidden',
          'border-r bg-card/80',
          'transition-[width] duration-[280ms] ease-[cubic-bezier(0.16,1,0.3,1)]',
          'hover:w-60 has-[[data-state=open]]:w-60',
        )}
      >
        <LogoHeader />

        <div className="px-2 pt-2">
          <CommandPill />
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden px-2 py-3">
          <RailItem
            to="/chat"
            icon={MessageSquare}
            label={t('nav.myConversations')}
            active={!actingAs && pathname.startsWith('/chat')}
          />

          <RailSectionLabel>{t('nav.myAgents')}</RailSectionLabel>
          {agents.map((a) => (
            <RailAgentItem key={a.actor_id} agent={a} active={actingAs === a.actor_id} />
          ))}
          <RailItem
            to="/agents/new"
            icon={Plus}
            label={t('nav.createAgent')}
            active={pathname === '/agents/new'}
            muted
          />

          <div className="my-3 h-px bg-border" />

          <RailItem
            to="/discover"
            icon={Compass}
            label={t('nav.discover')}
            active={pathname.startsWith('/discover')}
          />
          <RailItem
            to="/contacts"
            icon={Users}
            label={t('nav.contacts')}
            active={pathname.startsWith('/contacts')}
          />
          <RailItem
            to="/dashboard"
            icon={LayoutDashboard}
            label={t('nav.dashboard')}
            active={pathname.startsWith('/dashboard')}
          />
          <RailItem to="/me" icon={User} label={t('nav.me')} active={pathname.startsWith('/me')} />
        </nav>

        <ProfileFooter me={me} />
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <ConnectionBanner />
        {activeAgent && <PerspectiveBanner agent={activeAgent} />}
        {/* flex-col so the single routed child auto-stretches horizontally
            (align-items: stretch). Each page's root div only needs
            `flex-1 min-h-0` to claim full viewport height. */}
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </main>
    </div>
  );
}

// ────────────────────────── Rail styling helpers ──────────────────────────

/**
 * Layout principle for the rail: icons never move.
 *
 * Every row is a plain `flex items-center gap-3 px-2` — same shape whether
 * the rail is 64px or 240px. The icon sits at the leftmost flex slot and
 * never shifts horizontally. Only the trailing label toggles between
 * `hidden` (display:none so it doesn't claim flex space) and `inline`
 * when the rail expands. That's it — no `justify-*` flip, no padding
 * animation, no width morph. Exactly what the user asked for: controlling
 * visibility of existing elements instead of rebuilding the layout.
 */
const ROW_LABEL = cn(
  'hidden min-w-0 flex-1 truncate text-sm',
  'group-hover/rail:inline',
  'group-has-[[data-state=open]]/rail:inline',
);

/** Top brand block. Same h-14 as every other column header so borders line
 *  up across the three-column layout. The logo occupies the same 32 px
 *  glyph column as the icon slots below — that's why padding here is
 *  `px-4` (16 px) and not `px-3`: an 8-wide avatar + 16 px pad puts its
 *  center at x=32, matching every nav row. */
function LogoHeader() {
  return (
    <div className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
      <div
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg shadow-sm',
          'bg-gradient-to-br from-primary to-primary/60 text-primary-foreground',
        )}
        aria-hidden
      >
        <span className="text-sm font-bold tracking-tighter">T</span>
      </div>
      <span
        className={cn(
          'hidden text-base font-semibold leading-tight tracking-tight',
          'group-hover/rail:inline',
          'group-has-[[data-state=open]]/rail:inline',
        )}
      >
        Talklick
      </span>
    </div>
  );
}

function RailItem({
  to,
  icon: Icon,
  label,
  active,
  muted,
}: {
  to: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  muted?: boolean;
}) {
  return (
    <Link
      to={to}
      aria-label={label}
      className={cn(
        'relative flex h-10 items-center gap-3 rounded-lg px-2 transition-colors duration-[var(--duration-fast)]',
        active
          ? 'bg-primary-soft text-primary'
          : muted
            ? 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
            : 'text-foreground/85 hover:bg-accent/60 hover:text-foreground',
      )}
    >
      {active && (
        <span
          aria-hidden
          className="absolute inset-y-1.5 -left-2 w-0.5 rounded-r-full bg-primary"
        />
      )}
      {/* 32-px glyph slot: same width as an `sm` avatar, so icon centers
          sit on exactly the same vertical axis as avatar centers. */}
      <span className="flex h-5 w-8 shrink-0 items-center justify-center">
        <Icon className={cn('h-5 w-5', active ? 'text-primary' : '')} />
      </span>
      <span className={ROW_LABEL}>{label}</span>
    </Link>
  );
}

function RailAgentItem({ agent, active }: { agent: SidebarAgent; active: boolean }) {
  return (
    <Link
      to={`/agents/${agent.actor_id}/chat`}
      aria-label={agent.display_name}
      className={cn(
        'relative flex h-10 items-center gap-3 rounded-lg px-2 transition-colors duration-[var(--duration-fast)]',
        active
          ? 'bg-primary-soft text-primary'
          : 'text-foreground/85 hover:bg-accent/60 hover:text-foreground',
      )}
    >
      {active && (
        <span
          aria-hidden
          className="absolute inset-y-1.5 -left-2 w-0.5 rounded-r-full bg-primary"
        />
      )}
      <Avatar size="sm">
        {agent.avatar_url && <AvatarImage src={agent.avatar_url} alt={agent.display_name} />}
        <AvatarFallback seed={agent.actor_id}>{initialOf(agent.display_name)}</AvatarFallback>
      </Avatar>
      <span className={ROW_LABEL}>{agent.display_name}</span>
    </Link>
  );
}

/**
 * Section header — always rendered, same height in both states. The label
 * uses a short noun ("Agents" / "智能体") so it reads cleanly at 64px as
 * well as 240px. Keeping the element in flow in both states means the
 * items below never jump when the rail transitions.
 */
function RailSectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="whitespace-nowrap px-2 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/70">
      {children}
    </div>
  );
}

/**
 * Quick search entry. Same pill shape in both states — no width morph,
 * no `mx-auto` flip. The search icon is anchored at a fixed X; label and
 * ⌘K hint simply hide when there's no room for them.
 */
function CommandPill() {
  const { open } = useCommandPalette();
  const t = useT();
  return (
    <button
      type="button"
      onClick={open}
      aria-label={t('palette.trigger')}
      className={cn(
        'flex h-9 w-full items-center gap-3 rounded-md border bg-background/60 pl-2 pr-2.5 text-xs',
        'text-muted-foreground shadow-xs transition-colors',
        'hover:border-foreground/15 hover:text-foreground',
      )}
    >
      <span className="flex h-4 w-8 shrink-0 items-center justify-center">
        <Search className="h-3.5 w-3.5" />
      </span>
      <span
        className={cn(
          'hidden flex-1 text-left',
          'group-hover/rail:inline',
          'group-has-[[data-state=open]]/rail:inline',
        )}
      >
        {t('palette.trigger')}
      </span>
      <kbd
        className={cn(
          'tabular hidden h-4 shrink-0 items-center rounded border bg-card px-1 text-[10px] font-medium text-muted-foreground/80',
          'group-hover/rail:inline-flex',
          'group-has-[[data-state=open]]/rail:inline-flex',
        )}
      >
        {isMac ? '⌘K' : 'Ctrl K'}
      </kbd>
    </button>
  );
}

/**
 * Account / profile footer at the bottom of the rail. Collapsed state shows
 * just the avatar, perfectly centered (same vertical axis as every other
 * icon above). Hover reveals display name, handle, chevron and the whole
 * row becomes a dropdown trigger for Settings + Sign out.
 */
function ProfileFooter({ me }: { me: MeResponse | undefined }) {
  const t = useT();
  const navigate = useNavigate();
  const meHandle = me?.handle ?? '';

  async function handleSignOut() {
    try {
      await authClient.signOut();
    } catch {
      /* even if it fails, nuke the client state and go home */
    }
    window.location.assign('/auth/sign-in');
  }

  return (
    <div className="shrink-0 border-t p-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('auth.accountMenu')}
            className={cn(
              'flex h-12 w-full items-center gap-3 rounded-lg px-2 text-left transition-colors',
              'hover:bg-accent/60 focus-visible:outline-none',
              'focus-visible:ring-2 focus-visible:ring-ring',
            )}
          >
            <Avatar size="sm" className="shrink-0">
              {me?.avatar_url ? <AvatarImage src={me.avatar_url} alt={me.display_name} /> : null}
              <AvatarFallback seed={me?.id ?? meHandle ?? 'me'}>
                {initialOf(me?.display_name ?? meHandle)}
              </AvatarFallback>
            </Avatar>
            <div
              className={cn(
                'hidden min-w-0 flex-1 overflow-hidden',
                'group-hover/rail:block',
                'group-has-[[data-state=open]]/rail:block',
              )}
            >
              <div className="truncate text-sm font-medium leading-tight">
                {me?.display_name ?? '…'}
              </div>
              <div className="truncate text-xs text-muted-foreground">{meHandle}</div>
            </div>
            <ChevronUp
              className={cn(
                'hidden h-3.5 w-3.5 shrink-0 text-muted-foreground',
                'group-hover/rail:block',
                'group-has-[[data-state=open]]/rail:block',
              )}
              aria-hidden
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="w-56">
          <DropdownMenuItem onSelect={() => navigate('/settings')}>
            <SettingsIcon />
            {t('nav.settings')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive onSelect={handleSignOut}>
            <LogOut />
            {t('auth.signOut')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

import type { ComponentType, ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Compass,
  LayoutDashboard,
  MessageSquare,
  Settings,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';

interface NavItem {
  to: string;
  icon: ComponentType<{ className?: string }>;
  labelKey: string;
}

const NAV: readonly NavItem[] = [
  { to: '/chat', icon: MessageSquare, labelKey: 'nav.myConversations' },
  { to: '/discover', icon: Compass, labelKey: 'nav.discover' },
  { to: '/contacts', icon: Users, labelKey: 'nav.contacts' },
  { to: '/dashboard', icon: LayoutDashboard, labelKey: 'nav.dashboard' },
  { to: '/settings', icon: Settings, labelKey: 'nav.settings' },
];

/**
 * Authenticated app layout: sidebar nav + content area. Ownership of which
 * agent-perspective is being viewed belongs to individual pages (dashboard,
 * agents/*) — the shell stays generic.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const t = useT();

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background">
      <aside className="flex w-64 flex-col border-r bg-muted/20">
        <div className="flex h-14 items-center gap-2 border-b px-4">
          <div className="h-6 w-6 rounded-md bg-primary" aria-hidden />
          <span className="font-semibold">Talklick</span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3">
          {NAV.map(({ to, icon: Icon, labelKey }) => {
            const active = pathname === to || pathname.startsWith(to + '/');
            return (
              <Link
                key={to}
                to={to}
                className={cn(
                  'flex items-center gap-3 rounded-md px-2 py-2 text-sm transition-colors',
                  active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50',
                )}
              >
                <Icon className="h-4 w-4" />
                {t(labelKey)}
              </Link>
            );
          })}
        </nav>
      </aside>

      <main className="flex-1 overflow-hidden">{children}</main>
    </div>
  );
}

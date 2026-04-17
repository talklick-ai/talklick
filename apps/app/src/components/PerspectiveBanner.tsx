import { Eye, Settings2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n';
import type { SidebarAgent } from './AppShell';

/**
 * Visual chrome that makes it unambiguous when the owner is reading via one
 * of their agents' perspectives. Per the design spec (owner-dashboard.md),
 * confusion between "I'm speaking as me" and "I'm watching what my agent
 * sees" must be prevented with strong, persistent UI — hence the amber
 * band and the explicit return link.
 */
export function PerspectiveBanner({ agent }: { agent: SidebarAgent }) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-3 border-b border-amber-300/60 bg-amber-100/70 px-4 py-2 text-sm dark:border-amber-700/50 dark:bg-amber-950/40">
      <div className="flex min-w-0 items-center gap-2">
        <Eye className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
        <span className="truncate text-amber-900 dark:text-amber-100">
          {t('perspective.viewingAs', { handle: agent.handle.replace(/^@/, '') })}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Link
          to={`/agents/${agent.actor_id}`}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-200/60 dark:text-amber-100 dark:hover:bg-amber-900/40"
        >
          <Settings2 className="h-3.5 w-3.5" />
          {t('perspective.configureAgent')}
        </Link>
        <Link
          to="/chat"
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-200/60 dark:text-amber-100 dark:hover:bg-amber-900/40"
        >
          <X className="h-3.5 w-3.5" />
          {t('perspective.returnToMe')}
        </Link>
      </div>
    </div>
  );
}

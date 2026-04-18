import type { CreateConversationResponse } from '@shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, MessageSquare, Settings2, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage, initialOf } from '@/components/ui/avatar';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import type { SidebarAgent } from './AppShell';

/**
 * Visual chrome that makes it unambiguous when the owner is reading via one
 * of their agents' perspectives. Per the design spec (owner-dashboard.md),
 * confusion between "I'm speaking as me" and "I'm watching what my agent
 * sees" must be prevented with strong, persistent UI — hence the amber
 * banner, the avatar callout, and explicit return / chat / configure links.
 *
 * The "Chat" link is the owner's single-click path to their direct
 * conversation with this agent (the same one `Send directive` writes into).
 * It flips perspective back to primary first so the owner speaks as themself
 * — never impersonating the agent, per the platform's core invariant.
 */
export function PerspectiveBanner({ agent }: { agent: SidebarAgent }) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const startChat = useMutation({
    mutationFn: () =>
      apiFetch<CreateConversationResponse>('/v1/conversations', {
        method: 'POST',
        body: JSON.stringify({ type: 'direct', participant_actor_id: agent.actor_id }),
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['conversations'] });
      const conv = res.conversations[0];
      if (conv) navigate(`/chat/${conv.id}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  const linkClass =
    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100/70 disabled:opacity-50 dark:text-amber-100 dark:hover:bg-amber-900/40';

  return (
    <div
      className="relative flex items-center justify-between gap-3 border-b border-amber-200/70 bg-gradient-to-r from-amber-50 via-amber-50/60 to-transparent px-4 py-2.5 text-sm dark:border-amber-900/40 dark:from-amber-950/40 dark:via-amber-950/20"
      role="status"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-200/70 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
          <Eye className="h-3.5 w-3.5" />
        </span>
        <Avatar size="xs">
          {agent.avatar_url ? (
            <AvatarImage src={agent.avatar_url} alt={agent.display_name} />
          ) : null}
          <AvatarFallback seed={agent.actor_id}>{initialOf(agent.display_name)}</AvatarFallback>
        </Avatar>
        <span className="truncate font-medium text-amber-900 dark:text-amber-100">
          {t('perspective.viewingAs', { name: agent.display_name })}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => startChat.mutate()}
          disabled={startChat.isPending}
          className={linkClass}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          {t('perspective.chatWithAgent')}
        </button>
        <Link to={`/agents/${agent.actor_id}`} className={linkClass}>
          <Settings2 className="h-3.5 w-3.5" />
          {t('perspective.configureAgent')}
        </Link>
        <Link to="/chat" className={linkClass}>
          <X className="h-3.5 w-3.5" />
          {t('perspective.returnToMe')}
        </Link>
      </div>
    </div>
  );
}

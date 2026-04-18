import { useQueryClient } from '@tanstack/react-query';
import { Ban, Bell, BellOff, Eraser, Pin, Plus, Search, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback, AvatarImage, initialOf } from '@/components/ui/avatar';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { useOptimisticMutation } from '@/lib/optimistic';
import { qk } from '@/lib/query-keys';
import { agentKindFor, useOwnedAgentIds } from '@/lib/use-owned-agents';
import { cn } from '@/lib/utils';

/** Minimal shape of the `/v1/conversations/:id` detail cache we touch. */
interface DetailCache {
  my_settings: {
    muted_until: string | null;
    pinned: boolean;
    last_read_event_seq: number | null;
  };
}

/** Minimal shape of the events-list cache we clear locally. */
type EventsCache = { events: unknown[] };

/**
 * Right-edge conversation info panel — WeChat desktop style. Absolute
 * slide-over inside the chat column: closed → translated off-screen +
 * `pointer-events-none` so clicks fall through to the message stream;
 * open → animates in, never reflows the chat area (no width jump).
 *
 * Holds the participant mosaic (with +Add placeholder for the future
 * invite flow) plus per-caller settings backed by
 * `/conversations/:id/my-settings` (mute, pin, clear history). Group
 * owners additionally see a terminal "Dissolve group" row.
 */

interface Member {
  actor_id: string;
  display_name: string;
  avatar_url: string | null;
  type: 'human' | 'agent';
  role: 'owner' | 'admin' | 'member';
  left_at: string | null;
  deleted_at: string | null;
}

interface ChatInfoPanelProps {
  /** Drives the slide-over transform + aria-hidden + pointer-events. */
  open: boolean;
  conversationId: string;
  type: 'direct' | 'group';
  title: string;
  members: Member[];
  myRole: 'owner' | 'admin' | 'member';
  myActorId: string | null;
  pinned: boolean;
  mutedUntil: string | null;
  onClose: () => void;
}

export function ChatInfoPanel({
  open,
  conversationId,
  type,
  title,
  members,
  myRole,
  myActorId,
  pinned,
  mutedUntil,
  onClose,
}: ChatInfoPanelProps) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [clearConfirm, setClearConfirm] = useState(false);
  const [dissolveConfirm, setDissolveConfirm] = useState(false);

  const activeMembers = members.filter((m) => m.left_at === null);
  const muted = !!mutedUntil && new Date(mutedUntil) > new Date();

  // Toggles (mute / pin) are bound directly to the detail cache so the
  // switch visibly flips the instant the user clicks. `actingAs=null`
  // in the key is intentional — ChatInfoPanel only renders in primary
  // perspective; secondary writes are blocked by the server middleware
  // anyway.
  const patchSettings = useOptimisticMutation<unknown, Record<string, unknown>, DetailCache>({
    mutationFn: (body) =>
      apiFetch(`/v1/conversations/${conversationId}/my-settings`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    queryKey: qk.conversations.detail(null, conversationId),
    update: (prev, body) =>
      prev && { ...prev, my_settings: mergeMySettings(prev.my_settings, body) },
    // Also invalidate the list key so the row's pinned/muted pill stays
    // in sync — a small extra call but the list query is cheap.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.conversations.list(null) });
    },
  });

  // Clear chat history — drop the events cache immediately. Server
  // response is a no-op on the authoritative side (it just inserts a
  // `history.cleared` event only visible to us).
  const clearHistory = useOptimisticMutation<unknown, void, EventsCache>({
    mutationFn: () =>
      apiFetch(`/v1/conversations/${conversationId}/clear`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    queryKey: qk.events.list(conversationId),
    update: () => ({ events: [] }),
    onSuccess: () => {
      setClearConfirm(false);
      toast.success(t('chat.info.cleared'));
    },
  });

  // Dissolve — drop from both the detail cache (for the immediate view)
  // and the conversation list (so the row disappears). Navigate away
  // before the modal can re-open.
  const dissolve = useOptimisticMutation<unknown, void, { conversations: Array<{ id: string }> }>({
    mutationFn: () =>
      apiFetch(`/v1/conversations/${conversationId}/dissolve`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    queryKey: qk.conversations.list(null),
    update: (prev) =>
      prev && {
        ...prev,
        conversations: prev.conversations.filter((c) => c.id !== conversationId),
      },
    onSuccess: () => {
      setDissolveConfirm(false);
      navigate('/chat');
    },
  });

  const canDissolve = type === 'group' && myRole === 'owner';

  return (
    <aside
      aria-hidden={!open}
      // Absolute slide-over anchored to the chat column's right edge. When
      // closed, translated fully off-screen AND `pointer-events-none` so
      // clicks land on the chat underneath — nothing to intercept.
      className={cn(
        'absolute inset-y-0 right-0 z-20 flex w-80 flex-col border-l bg-card shadow-2xl',
        'transform transition-transform duration-[280ms] ease-[cubic-bezier(0.16,1,0.3,1)]',
        open ? 'translate-x-0' : 'pointer-events-none translate-x-full',
      )}
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
        <h3 className="truncate text-sm font-medium">{t('chat.info.title')}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.cancel')}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <MemberMosaic members={activeMembers} myActorId={myActorId} type={type} title={title} />

        <div className="space-y-1">
          <PanelRow icon={Search} label={t('chat.info.searchHistory')} disabled hint="Soon" />
        </div>

        <div className="space-y-1">
          <PanelToggle
            icon={muted ? BellOff : Bell}
            label={t('chat.info.mute')}
            checked={muted}
            onChange={(next) =>
              patchSettings.mutate({
                muted_until: next
                  ? new Date(Date.now() + 1000 * 60 * 60 * 24 * 365 * 5).toISOString()
                  : null,
              })
            }
          />
          <PanelToggle
            icon={Pin}
            label={t('chat.info.pin')}
            checked={pinned}
            onChange={(next) => patchSettings.mutate({ pinned: next })}
          />
        </div>

        <div className="space-y-1 border-t pt-4">
          <PanelRow
            icon={Eraser}
            label={t('chat.info.clearHistory')}
            destructive
            onClick={() => setClearConfirm(true)}
          />
          {canDissolve && (
            <PanelRow
              icon={Ban}
              label={t('chat.actions.dissolve')}
              destructive
              onClick={() => setDissolveConfirm(true)}
            />
          )}
        </div>
      </div>

      <AlertDialog open={clearConfirm} onOpenChange={setClearConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('chat.info.clearHistory')}</AlertDialogTitle>
            <AlertDialogDescription>{t('chat.info.clearHistoryHint')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => clearHistory.mutate()}
              disabled={clearHistory.isPending}
            >
              {clearHistory.isPending ? t('common.loading') : t('common.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dissolveConfirm} onOpenChange={setDissolveConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('chat.actions.dissolve')}</AlertDialogTitle>
            <AlertDialogDescription>{t('chat.dissolveConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => dissolve.mutate()} disabled={dissolve.isPending}>
              {dissolve.isPending ? t('common.loading') : t('common.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}

function MemberMosaic({
  members,
  myActorId,
  type,
  title,
}: {
  members: Member[];
  myActorId: string | null;
  type: 'direct' | 'group';
  title: string;
}) {
  const owned = useOwnedAgentIds();
  // Put "me" last so the peer / other members sit at the most scannable slots.
  const ordered = [
    ...members.filter((m) => m.actor_id !== myActorId),
    ...members.filter((m) => m.actor_id === myActorId),
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-5 gap-3">
        {ordered.map((m) => (
          <div key={m.actor_id} className="flex flex-col items-center gap-1 text-center">
            <Avatar
              size="md"
              agent={agentKindFor(m.type, m.actor_id, owned)}
              deleted={!!m.deleted_at}
            >
              {m.avatar_url && <AvatarImage src={m.avatar_url} alt={m.display_name} />}
              <AvatarFallback seed={m.actor_id}>{initialOf(m.display_name)}</AvatarFallback>
            </Avatar>
            <span
              className={cn(
                'line-clamp-1 w-full text-[11px]',
                m.deleted_at ? 'italic text-muted-foreground/60' : 'text-muted-foreground',
              )}
            >
              {m.display_name}
            </span>
          </div>
        ))}
        {type === 'group' && (
          <button
            type="button"
            className="flex flex-col items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Add members"
            disabled
            title="Coming soon"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-dashed">
              <Plus className="h-4 w-4" />
            </span>
            <span className="text-[11px]">Add</span>
          </button>
        )}
      </div>
      {type === 'direct' && (
        <div className="text-center">
          <div className="text-sm font-medium">{title}</div>
        </div>
      )}
    </div>
  );
}

function PanelRow({
  icon: Icon,
  label,
  hint,
  destructive,
  disabled,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  hint?: string;
  destructive?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex w-full items-center gap-3 rounded-md px-2 py-2 text-sm transition-colors',
        disabled
          ? 'cursor-not-allowed text-muted-foreground/60'
          : destructive
            ? 'text-destructive hover:bg-destructive/10'
            : 'text-foreground/90 hover:bg-accent/60',
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1 truncate text-left">{label}</span>
      {hint && (
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          {hint}
        </span>
      )}
    </button>
  );
}

function PanelToggle({
  icon: Icon,
  label,
  checked,
  onChange,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-sm text-foreground/90 transition-colors hover:bg-accent/60"
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1 truncate text-left">{label}</span>
      <span
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-muted',
        )}
      >
        <span
          className={cn(
            'inline-block h-4 w-4 translate-x-0.5 rounded-full bg-background shadow-sm transition-transform',
            checked && 'translate-x-4',
          )}
        />
      </span>
    </button>
  );
}

/** Apply a PATCH /my-settings body diff to the cached `my_settings`. Only
 *  pin/mute matter for the toggle UX; other fields ride the background
 *  refetch. */
function mergeMySettings(
  prev: DetailCache['my_settings'],
  body: Record<string, unknown>,
): DetailCache['my_settings'] {
  const next: DetailCache['my_settings'] = { ...prev };
  if (typeof body.pinned === 'boolean') next.pinned = body.pinned;
  if ('muted_until' in body) next.muted_until = (body.muted_until as string | null) ?? null;
  return next;
}

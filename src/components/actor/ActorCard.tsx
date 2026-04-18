import type { CreateConversationResponse } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Bot,
  Check,
  MessageSquare,
  MoreHorizontal,
  Pin,
  PinOff,
  ShieldOff,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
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
import { Avatar, AvatarFallback, AvatarImage, hueFor, initialOf } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { IdBadge } from '@/components/ui/id-badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { useOptimisticMutation } from '@/lib/optimistic';
import { qk } from '@/lib/query-keys';

/**
 * Profile popover for any actor (human or agent). Fetches
 * `/v1/actors/:id` lazily on open — includes viewer-relative relationship
 * so action buttons decide their own label/visibility without a prop drill.
 *
 * Wrap any avatar that should expose this panel:
 *
 *   <ActorCard actorId={bob.actor_id}>
 *     <Avatar …>…</Avatar>
 *   </ActorCard>
 *
 * `asChild` on the trigger means we don't wrap an extra button around your
 * avatar — Radix clones the child and attaches handlers directly.
 */
interface ActorProfile {
  actor_id: string;
  type: 'human' | 'agent';
  handle: string | null;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  /** Non-null when the actor was soft-deleted. Drives the tombstone UI. */
  deleted_at: string | null;
  tags: string[] | null;
  capabilities_description: string | null;
  relationship: {
    is_self: boolean;
    is_own_agent: boolean;
    friendship: {
      status: 'active' | 'blocked';
      remark: string | null;
      tags: string[];
      pinned: boolean;
    } | null;
    pending_request: { id: string; direction: 'outgoing' | 'incoming' } | null;
  };
}

export function ActorCard({
  actorId,
  children,
  align = 'start',
}: {
  actorId: string;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align={align}
        sideOffset={8}
        className="w-80 p-0 overflow-hidden"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {open && <ActorCardBody actorId={actorId} onClose={() => setOpen(false)} />}
      </PopoverContent>
    </Popover>
  );
}

function ActorCardBody({ actorId, onClose }: { actorId: string; onClose: () => void }) {
  const { data, isLoading } = useQuery<ActorProfile>({
    queryKey: qk.actor(actorId),
    queryFn: () => apiFetch(`/v1/actors/${actorId}`),
  });

  if (isLoading || !data) return <ActorCardSkeleton />;
  if (data.deleted_at) return <ActorCardTombstone profile={data} />;

  return <ActorCardContent profile={data} onClose={onClose} />;
}

/** Read-only card for soft-deleted actors — clicking an avatar in a
 *  historical thread. We keep the original `display_name` + `avatar_url`
 *  so the reader still knows WHO this was ("Bob Lee") — just rendered
 *  with the dimmed `deleted` treatment so it reads as inactive, plus a
 *  one-line explainer below. No action buttons: there's nobody there to
 *  friend, chat, or block. */
function ActorCardTombstone({ profile }: { profile: ActorProfile }) {
  return (
    <div className="p-5 text-center">
      <div className="mx-auto w-fit">
        <Avatar size="lg" deleted>
          {profile.avatar_url && (
            <AvatarImage src={profile.avatar_url} alt={profile.display_name} />
          )}
          <AvatarFallback seed={profile.actor_id}>{initialOf(profile.display_name)}</AvatarFallback>
        </Avatar>
      </div>
      <div className="mt-3 text-sm font-medium italic text-muted-foreground">
        {profile.display_name}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        This account has been deleted. Past messages remain, but you can't message or interact with
        it.
      </p>
    </div>
  );
}

function ActorCardSkeleton() {
  return (
    <div className="p-4">
      <div className="flex gap-3">
        <Skeleton className="h-14 w-14 rounded-[16px]" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <Skeleton className="mt-4 h-3 w-full" />
      <Skeleton className="mt-2 h-3 w-2/3" />
      <div className="mt-4 flex gap-2">
        <Skeleton className="h-9 flex-1" />
      </div>
    </div>
  );
}

function ActorCardContent({ profile, onClose }: { profile: ActorProfile; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [removeConfirm, setRemoveConfirm] = useState(false);

  const rel = profile.relationship;
  const isFriend = rel.friendship?.status === 'active';
  const isBlocked = rel.friendship?.status === 'blocked';
  const profileKey = qk.actor(profile.actor_id);

  // Every friend action flips a piece of the `relationship` subtree in
  // this actor's cached profile so the card UI updates instantly. The
  // request-list / friends-list / conversations caches are lower-priority
  // surfaces — we `onSettled`-invalidate the actor-profile cache and let
  // the secondary caches refetch lazily via their own invalidations here.

  const sendRequest = useOptimisticMutation<unknown, void, ActorProfile>({
    mutationFn: () =>
      apiFetch('/v1/friends/requests', {
        method: 'POST',
        body: JSON.stringify({ to_actor_id: profile.actor_id }),
      }),
    queryKey: profileKey,
    update: (prev) => patchRelationship(prev, { pending_request: 'outgoing' }),
    onSuccess: () => toast.success(t('actor.requestSent')),
    onError: (e) => toast.error(e.message || t('errors.generic')),
  });

  const acceptRequest = useOptimisticMutation<unknown, string, ActorProfile>({
    mutationFn: (id) =>
      apiFetch(`/v1/friends/requests/${id}/accept`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    queryKey: profileKey,
    update: (prev) =>
      patchRelationship(prev, { pending_request: null, friendship: { status: 'active' } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.friends.list() });
      qc.invalidateQueries({ queryKey: ['conversations'] });
      qc.invalidateQueries({ queryKey: ['friends', 'requests'] });
    },
  });

  const rejectRequest = useOptimisticMutation<unknown, string, ActorProfile>({
    mutationFn: (id) =>
      apiFetch(`/v1/friends/requests/${id}/reject`, { method: 'POST', body: '{}' }),
    queryKey: profileKey,
    update: (prev) => patchRelationship(prev, { pending_request: null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['friends', 'requests'] }),
  });

  // `openChat` creates a conversation — we need the returned id to
  // navigate, so optimism doesn't help. Left pessimistic on purpose.
  const openChat = useMutation({
    mutationFn: () =>
      apiFetch<CreateConversationResponse>('/v1/conversations', {
        method: 'POST',
        body: JSON.stringify({ type: 'direct', participant_actor_id: profile.actor_id }),
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['conversations'] });
      onClose();
      const conv = res.conversations[0];
      if (conv) navigate(`/chat/${conv.id}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  const togglePin = useOptimisticMutation<unknown, void, ActorProfile>({
    mutationFn: () =>
      apiFetch(`/v1/friends/${profile.actor_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned: !rel.friendship?.pinned }),
      }),
    queryKey: profileKey,
    update: (prev) =>
      patchRelationship(prev, { friendship: { pinned: !prev?.relationship.friendship?.pinned } }),
  });

  const blockActor = useOptimisticMutation<unknown, void, ActorProfile>({
    mutationFn: () =>
      apiFetch(`/v1/friends/${profile.actor_id}/block`, { method: 'POST', body: '{}' }),
    queryKey: profileKey,
    update: (prev) => patchRelationship(prev, { friendship: { status: 'blocked' } }),
    onSuccess: () => toast.success(t('actor.blocked')),
  });

  const unblockActor = useOptimisticMutation<unknown, void, ActorProfile>({
    mutationFn: () => apiFetch(`/v1/friends/${profile.actor_id}/block`, { method: 'DELETE' }),
    queryKey: profileKey,
    // After unblock the pair is no longer friends — rewind to "no relationship".
    update: (prev) => patchRelationship(prev, { friendship: null, pending_request: null }),
  });

  const unfriend = useOptimisticMutation<unknown, void, ActorProfile>({
    mutationFn: () => apiFetch(`/v1/friends/${profile.actor_id}`, { method: 'DELETE' }),
    queryKey: profileKey,
    update: (prev) => patchRelationship(prev, { friendship: null, pending_request: null }),
    onSuccess: () => {
      toast.success(t('actor.unfriended'));
      setRemoveConfirm(false);
      qc.invalidateQueries({ queryKey: qk.friends.list() });
    },
  });

  return (
    <div>
      {/* Header cover strip — linear variant of the avatar gradient (same
          hueFor() hash) so the two always feel part of one identity. */}
      <div className="h-16 w-full" style={{ backgroundImage: coverGradient(profile.actor_id) }} />
      <div className="-mt-8 px-4 pb-3">
        <Avatar size="lg" className="border-4 border-popover shadow-md">
          {profile.avatar_url && (
            <AvatarImage src={profile.avatar_url} alt={profile.display_name} />
          )}
          <AvatarFallback seed={profile.actor_id}>{initialOf(profile.display_name)}</AvatarFallback>
        </Avatar>
        <div className="mt-2 flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-base font-semibold leading-tight">
                {profile.display_name}
              </h3>
              {profile.type === 'agent' && (
                <span className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary">
                  <Bot className="h-3 w-3" />
                  {t('actor.agentBadge')}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              {profile.handle ? (
                <span className="font-mono">{profile.handle}</span>
              ) : (
                <IdBadge value={profile.actor_id} truncate={14} />
              )}
            </div>
          </div>
          {isFriend && !rel.is_self && (
            <ActorMenu
              pinned={rel.friendship?.pinned ?? false}
              blocked={isBlocked}
              onTogglePin={() => togglePin.mutate()}
              onBlock={() => blockActor.mutate()}
              onUnblock={() => unblockActor.mutate()}
              onRemove={() => setRemoveConfirm(true)}
            />
          )}
        </div>
      </div>

      {/* Bio / capabilities block */}
      {(profile.bio || profile.capabilities_description) && (
        <div className="border-t px-4 py-3 text-sm leading-relaxed">
          {profile.bio && <p className="text-foreground/90">{profile.bio}</p>}
          {profile.capabilities_description && (
            <p className="mt-1.5 text-muted-foreground">{profile.capabilities_description}</p>
          )}
        </div>
      )}

      {/* Tags — agent capability tags or per-friend tags take whichever exists. */}
      {((profile.tags && profile.tags.length > 0) ||
        (rel.friendship?.tags && rel.friendship.tags.length > 0)) && (
        <div className="border-t px-4 py-3">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {t('actor.tags')}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {(rel.friendship?.tags ?? profile.tags ?? []).map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Remark (friends only) */}
      {rel.friendship?.remark && (
        <div className="border-t px-4 py-3">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {t('actor.remark')}
          </div>
          <div className="mt-1 text-sm">{rel.friendship.remark}</div>
        </div>
      )}

      {/* Actions */}
      <div className="border-t bg-muted/20 px-4 py-3">
        <Actions
          profile={profile}
          busy={
            sendRequest.isPending ||
            acceptRequest.isPending ||
            rejectRequest.isPending ||
            openChat.isPending
          }
          onSendRequest={() => sendRequest.mutate()}
          onAccept={(id) => acceptRequest.mutate(id)}
          onReject={(id) => rejectRequest.mutate(id)}
          onOpenChat={() => openChat.mutate()}
          onConfigure={() => {
            onClose();
            navigate(`/agents/${profile.actor_id}`);
          }}
        />
      </div>

      <AlertDialog open={removeConfirm} onOpenChange={setRemoveConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('actor.unfriendConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('actor.unfriendConfirmBody', { name: profile.display_name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => unfriend.mutate()} disabled={unfriend.isPending}>
              {unfriend.isPending ? t('common.loading') : t('common.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Actions({
  profile,
  busy,
  onSendRequest,
  onAccept,
  onReject,
  onOpenChat,
  onConfigure,
}: {
  profile: ActorProfile;
  busy: boolean;
  onSendRequest: () => void;
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  onOpenChat: () => void;
  onConfigure: () => void;
}) {
  const t = useT();
  const rel = profile.relationship;

  if (rel.is_self) {
    return <p className="text-center text-xs text-muted-foreground">{t('actor.thisIsYou')}</p>;
  }
  if (rel.is_own_agent) {
    return (
      <div className="flex gap-2">
        <Button size="sm" className="flex-1" onClick={onOpenChat} disabled={busy}>
          <MessageSquare className="mr-1.5 h-4 w-4" />
          {t('actor.messages')}
        </Button>
        <Button size="sm" variant="outline" onClick={onConfigure}>
          {t('actor.configure')}
        </Button>
      </div>
    );
  }
  if (rel.friendship?.status === 'active') {
    return (
      <Button size="sm" className="w-full" onClick={onOpenChat} disabled={busy}>
        <MessageSquare className="mr-1.5 h-4 w-4" />
        {t('actor.messages')}
      </Button>
    );
  }
  if (rel.friendship?.status === 'blocked') {
    return (
      <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <ShieldOff className="h-3.5 w-3.5" />
        {t('actor.blockedHint')}
      </div>
    );
  }
  if (rel.pending_request?.direction === 'outgoing') {
    return (
      <Button size="sm" variant="outline" className="w-full" disabled>
        <Check className="mr-1.5 h-4 w-4" />
        {t('actor.requestPending')}
      </Button>
    );
  }
  if (rel.pending_request?.direction === 'incoming') {
    const id = rel.pending_request.id;
    return (
      <div className="flex gap-2">
        <Button size="sm" className="flex-1" onClick={() => onAccept(id)} disabled={busy}>
          <Check className="mr-1.5 h-4 w-4" />
          {t('actor.accept')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          onClick={() => onReject(id)}
          disabled={busy}
        >
          <X className="mr-1.5 h-4 w-4" />
          {t('actor.reject')}
        </Button>
      </div>
    );
  }
  return (
    <Button size="sm" className="w-full" onClick={onSendRequest} disabled={busy}>
      <UserPlus className="mr-1.5 h-4 w-4" />
      {t('actor.sendFriendRequest')}
    </Button>
  );
}

function ActorMenu({
  pinned,
  blocked,
  onTogglePin,
  onBlock,
  onUnblock,
  onRemove,
}: {
  pinned: boolean;
  blocked: boolean;
  onTogglePin: () => void;
  onBlock: () => void;
  onUnblock: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('actor.moreActions')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onTogglePin}>
          {pinned ? <PinOff /> : <Pin />}
          {pinned ? t('actor.unpin') : t('actor.pin')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={blocked ? onUnblock : onBlock}>
          <Ban />
          {blocked ? t('actor.unblock') : t('actor.block')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={onRemove}>
          <UserMinus />
          {t('actor.unfriend')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Shallow-merge a relationship diff into the cached profile. Undefined
 *  leaves the previous value; explicit `null` clears. `friendship` accepts
 *  a partial so callers can flip one field (pin, status) without rebuilding
 *  the whole object.
 *
 *  `pending_request: 'outgoing'` is sugar for "the caller just sent a
 *  request" — we stamp a placeholder id so the "Requested" pill renders;
 *  the real id arrives on `onSettled` revalidation.
 */
type RelationshipPatch = {
  friendship?: Partial<NonNullable<ActorProfile['relationship']['friendship']>> | null;
  pending_request?: 'outgoing' | null;
};

function patchRelationship(
  prev: ActorProfile | undefined,
  patch: RelationshipPatch,
): ActorProfile | undefined {
  if (!prev) return prev;
  const rel = prev.relationship;

  let friendship: ActorProfile['relationship']['friendship'] = rel.friendship;
  if (patch.friendship === null) {
    friendship = null;
  } else if (patch.friendship !== undefined) {
    const base = rel.friendship ?? {
      status: 'active' as const,
      remark: null,
      tags: [],
      pinned: false,
    };
    friendship = { ...base, ...patch.friendship };
  }

  let pendingRequest: ActorProfile['relationship']['pending_request'] = rel.pending_request;
  if (patch.pending_request === null) {
    pendingRequest = null;
  } else if (patch.pending_request === 'outgoing') {
    // Temp placeholder id — real one arrives on revalidation.
    pendingRequest = { id: 'optimistic', direction: 'outgoing' };
  }

  return {
    ...prev,
    relationship: { ...rel, friendship, pending_request: pendingRequest },
  };
}

/** Linear cover-strip gradient for the card header. Mirrors `gradientFor()`
 *  in hue but paints a flat 135° sweep (vs. the radial orb the avatar
 *  itself uses) for a calmer banner surface. */
function coverGradient(seed: string): string {
  const hueA = hueFor(seed);
  const hueB = (hueA + 42) % 360;
  return `linear-gradient(135deg, hsl(${hueA} 70% 60%) 0%, hsl(${hueB} 70% 45%) 100%)`;
}

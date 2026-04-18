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
import { Avatar, AvatarFallback, AvatarImage, initialOf } from '@/components/ui/avatar';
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

  return <ActorCardContent profile={data} onClose={onClose} />;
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

  const invalidateRelationship = () => {
    qc.invalidateQueries({ queryKey: qk.actor(profile.actor_id) });
    qc.invalidateQueries({ queryKey: qk.friends.list() });
  };

  const sendRequest = useMutation({
    mutationFn: () =>
      apiFetch('/v1/friends/requests', {
        method: 'POST',
        body: JSON.stringify({ to_actor_id: profile.actor_id }),
      }),
    onSuccess: () => {
      invalidateRelationship();
      toast.success(t('actor.requestSent'));
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  const acceptRequest = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/v1/friends/requests/${id}/accept`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      invalidateRelationship();
      qc.invalidateQueries({ queryKey: ['conversations'] });
      qc.invalidateQueries({ queryKey: ['friends', 'requests'] });
    },
  });

  const rejectRequest = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/v1/friends/requests/${id}/reject`, { method: 'POST', body: '{}' }),
    onSuccess: () => {
      invalidateRelationship();
      qc.invalidateQueries({ queryKey: ['friends', 'requests'] });
    },
  });

  const openChat = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string }>('/v1/conversations', {
        method: 'POST',
        body: JSON.stringify({ type: 'direct', participant_actor_id: profile.actor_id }),
      }),
    onSuccess: (conv) => {
      qc.invalidateQueries({ queryKey: ['conversations'] });
      onClose();
      navigate(`/chat/${conv.id}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  const togglePin = useMutation({
    mutationFn: () =>
      apiFetch(`/v1/friends/${profile.actor_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned: !rel.friendship?.pinned }),
      }),
    onSuccess: invalidateRelationship,
  });

  const blockActor = useMutation({
    mutationFn: () =>
      apiFetch(`/v1/friends/${profile.actor_id}/block`, { method: 'POST', body: '{}' }),
    onSuccess: () => {
      invalidateRelationship();
      toast.success(t('actor.blocked'));
    },
  });

  const unblockActor = useMutation({
    mutationFn: () => apiFetch(`/v1/friends/${profile.actor_id}/block`, { method: 'DELETE' }),
    onSuccess: invalidateRelationship,
  });

  const unfriend = useMutation({
    mutationFn: () => apiFetch(`/v1/friends/${profile.actor_id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidateRelationship();
      toast.success(t('actor.unfriended'));
      setRemoveConfirm(false);
    },
  });

  return (
    <div>
      {/* Header with cover strip that echoes the seeded gradient — gives the
          card presence without a hero image we don't have. */}
      <div
        className="h-16 w-full"
        style={{
          backgroundImage: `linear-gradient(135deg, hsl(${hashHue(profile.actor_id)} 70% 60%) 0%, hsl(${(hashHue(profile.actor_id) + 42) % 360} 70% 45%) 100%)`,
        }}
      />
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

// FNV-1a → 360° hue, same algorithm as `<AvatarFallback>` so the cover
// strip matches the actor's avatar gradient.
function hashHue(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % 360;
}

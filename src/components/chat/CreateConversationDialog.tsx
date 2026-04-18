import type { CreateConversationResponse, FriendListItem } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, MessageSquare, Search, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, initialOf } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SkeletonRows } from '@/components/ui/skeleton-patterns';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

/**
 * Start a new chat — direct (1 friend) or group (2+ friends + name).
 * Controlled dialog: parent owns open state so the trigger can freely compose
 * with Tooltip / other Radix primitives without `asChild` chaining pitfalls.
 */
export function CreateConversationDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'direct' | 'group'>('direct');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<FriendListItem[]>([]);
  const [groupName, setGroupName] = useState('');

  const { data, isLoading } = useQuery<{ friends: FriendListItem[] }>({
    queryKey: qk.friends.list(),
    queryFn: () => apiFetch('/v1/friends'),
    enabled: open,
  });

  const friends = data?.friends ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter(
      (f) =>
        f.display_name.toLowerCase().includes(q) || f.handle?.toLowerCase().includes(q) || false,
    );
  }, [friends, query]);

  function reset() {
    setQuery('');
    setSelected([]);
    setGroupName('');
    setTab('direct');
  }

  // Group mode is multi-pick + name, so we still need a selection buffer.
  // Direct mode skips the whole toggle/selection ceremony — clicking a row
  // (or the hover-revealed "Start" button) fires the create mutation directly.
  function toggle(friend: FriendListItem) {
    setSelected((prev) => {
      const exists = prev.some((p) => p.actor_id === friend.actor_id);
      return exists ? prev.filter((p) => p.actor_id !== friend.actor_id) : [...prev, friend];
    });
  }

  const create = useMutation({
    mutationFn: async (directPeer?: FriendListItem) => {
      if (tab === 'direct') {
        const peer = directPeer ?? selected[0];
        if (!peer) throw new Error('No peer selected');
        return apiFetch<CreateConversationResponse>('/v1/conversations', {
          method: 'POST',
          body: JSON.stringify({ type: 'direct', participant_actor_id: peer.actor_id }),
        });
      }
      return apiFetch<CreateConversationResponse>('/v1/conversations', {
        method: 'POST',
        body: JSON.stringify({
          type: 'group',
          group_name: groupName.trim(),
          initial_members: selected.map((s) => s.actor_id),
        }),
      });
    },
    onSuccess: (res) => {
      // Creating a new conversation affects every perspective's list.
      qc.invalidateQueries({ queryKey: ['conversations'] });
      onOpenChange(false);
      reset();
      // Humans always land in one conversation: a freshly-created one, or
      // (for direct) the reused pair. `conversations[0]` is safe here.
      navigate(`/chat/${res.conversations[0]?.id}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  const canSubmitGroup = selected.length >= 2 && groupName.trim().length > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('chat.create.title')}</DialogTitle>
          <DialogDescription>{t('chat.create.hint')}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Tabs
            value={tab}
            onValueChange={(v) => {
              setTab(v as 'direct' | 'group');
              setSelected([]);
            }}
          >
            <TabsList className="w-full">
              <TabsTrigger value="direct" className="flex-1 gap-1.5">
                <MessageSquare className="h-3.5 w-3.5" />
                {t('chat.create.direct')}
              </TabsTrigger>
              <TabsTrigger value="group" className="flex-1 gap-1.5">
                <Users className="h-3.5 w-3.5" />
                {t('chat.create.group')}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="direct" className="space-y-3">
              <SearchField value={query} onChange={setQuery} />
              <FriendPicker
                mode="direct"
                friends={filtered}
                isLoading={isLoading}
                pending={create.isPending}
                onPick={(f) => create.mutate(f)}
              />
            </TabsContent>

            <TabsContent value="group" className="space-y-3">
              <Input
                placeholder={t('chat.create.groupName')}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
              />
              <SearchField value={query} onChange={setQuery} />
              {selected.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selected.map((s) => (
                    <button
                      type="button"
                      key={s.actor_id}
                      onClick={() => toggle(s)}
                      className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs text-primary"
                    >
                      {s.display_name}
                      <span aria-hidden>×</span>
                    </button>
                  ))}
                </div>
              )}
              <FriendPicker
                mode="group"
                friends={filtered}
                selected={selected}
                isLoading={isLoading}
                onPick={toggle}
              />
              <div className="text-[11px] text-muted-foreground">
                {t('chat.create.groupMinMembers', { count: selected.length })}
              </div>
            </TabsContent>
          </Tabs>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">{t('common.cancel')}</Button>
          </DialogClose>
          {tab === 'group' && (
            <Button
              disabled={!canSubmitGroup || create.isPending}
              onClick={() => create.mutate(undefined)}
            >
              {create.isPending ? t('common.loading') : t('chat.create.submit')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('common.search')}
        className="pl-8"
      />
    </div>
  );
}

type FriendPickerProps =
  | {
      mode: 'direct';
      friends: FriendListItem[];
      isLoading: boolean;
      pending: boolean;
      onPick: (f: FriendListItem) => void;
    }
  | {
      mode: 'group';
      friends: FriendListItem[];
      selected: FriendListItem[];
      isLoading: boolean;
      onPick: (f: FriendListItem) => void;
    };

/**
 * Friend picker. In `direct` mode a click on a row (or the hover-revealed
 * "Start" affordance on the right) fires onPick straight through to the
 * create mutation — no select-then-submit two-step. In `group` mode the
 * row toggles multi-select with a checkbox, since we still need a name.
 */
function FriendPicker(props: FriendPickerProps) {
  if (props.isLoading) {
    return (
      <div className="-mx-2 max-h-60 overflow-hidden rounded-md py-1">
        <SkeletonRows count={5} size="sm" />
      </div>
    );
  }
  if (props.friends.length === 0) {
    return (
      <div className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
        No friends to pick from yet.
      </div>
    );
  }
  return (
    <ul className="-mx-2 max-h-60 overflow-y-auto rounded-md">
      {props.friends.map((f) => (
        <li key={f.actor_id}>
          {props.mode === 'direct' ? (
            <DirectRow friend={f} onPick={props.onPick} pending={props.pending} />
          ) : (
            <GroupRow
              friend={f}
              onToggle={props.onPick}
              isSelected={props.selected.some((s) => s.actor_id === f.actor_id)}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function DirectRow({
  friend,
  onPick,
  pending,
}: {
  friend: FriendListItem;
  onPick: (f: FriendListItem) => void;
  pending: boolean;
}) {
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => onPick(friend)}
      className={cn(
        'group/row flex w-full items-center gap-3 rounded-md px-3 py-1.5 text-left',
        'transition-colors duration-[var(--duration-fast)] hover:bg-accent/60',
        'disabled:cursor-not-allowed disabled:opacity-50',
      )}
    >
      <Avatar
        size="sm"
        agent={friend.type === 'agent' ? (friend.is_owner ? 'owned' : 'external') : undefined}
      >
        <AvatarFallback seed={friend.actor_id}>{initialOf(friend.display_name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{friend.display_name}</div>
        {friend.handle && (
          <div className="truncate text-xs text-muted-foreground">{friend.handle}</div>
        )}
      </div>
      <span
        aria-hidden
        className={cn(
          'inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground',
          'opacity-0 transition-opacity duration-[var(--duration-fast)] group-hover/row:opacity-100 group-focus-visible/row:opacity-100',
        )}
      >
        Start
        <ArrowRight className="h-3 w-3" />
      </span>
    </button>
  );
}

function GroupRow({
  friend,
  onToggle,
  isSelected,
}: {
  friend: FriendListItem;
  onToggle: (f: FriendListItem) => void;
  isSelected: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onToggle(friend)}
      className={cn(
        'flex w-full items-center gap-3 rounded-md px-3 py-1.5 text-left transition-colors duration-[var(--duration-fast)] hover:bg-accent/60',
        isSelected && 'bg-primary-soft hover:bg-primary-soft',
      )}
    >
      <Avatar
        size="sm"
        agent={friend.type === 'agent' ? (friend.is_owner ? 'owned' : 'external') : undefined}
      >
        <AvatarFallback seed={friend.actor_id}>{initialOf(friend.display_name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{friend.display_name}</div>
        {friend.handle && (
          <div className="truncate text-xs text-muted-foreground">{friend.handle}</div>
        )}
      </div>
      <span
        aria-hidden
        className={cn(
          'flex h-4 w-4 items-center justify-center rounded-sm border',
          isSelected
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-muted-foreground/30',
        )}
      >
        {isSelected && <Check className="h-3 w-3" />}
      </span>
    </button>
  );
}

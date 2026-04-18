import type { FriendListItem } from '@talklick/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquare, Search, Users } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, initialsOf } from '@/components/ui/avatar';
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
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

interface CreatedConversation {
  id: string;
}

/**
 * Start a new conversation — direct (1 friend) or group (2+ friends + name).
 * Pulls the friend list, filters by search, accumulates a selection set, then
 * POSTs `/v1/conversations` with the right shape per tab.
 */
export function CreateConversationDialog({ trigger }: { trigger: ReactNode }) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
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

  function toggle(friend: FriendListItem) {
    setSelected((prev) => {
      const exists = prev.some((p) => p.actor_id === friend.actor_id);
      if (tab === 'direct') return exists ? [] : [friend];
      return exists ? prev.filter((p) => p.actor_id !== friend.actor_id) : [...prev, friend];
    });
  }

  const create = useMutation({
    mutationFn: async () => {
      if (tab === 'direct') {
        const peer = selected[0];
        if (!peer) throw new Error('No peer selected');
        return apiFetch<CreatedConversation>('/v1/conversations', {
          method: 'POST',
          body: JSON.stringify({ type: 'direct', participant_actor_id: peer.actor_id }),
        });
      }
      return apiFetch<CreatedConversation>('/v1/conversations', {
        method: 'POST',
        body: JSON.stringify({
          type: 'group',
          group_name: groupName.trim(),
          initial_members: selected.map((s) => s.actor_id),
        }),
      });
    },
    onSuccess: (conv) => {
      // Creating a new conversation affects every perspective's list.
      qc.invalidateQueries({ queryKey: ['conversations'] });
      setOpen(false);
      reset();
      navigate(`/chat/${conv.id}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  const canSubmit =
    tab === 'direct' ? selected.length === 1 : selected.length >= 2 && groupName.trim().length > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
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
                friends={filtered}
                selected={selected}
                isLoading={isLoading}
                onToggle={toggle}
                singleSelect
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
                friends={filtered}
                selected={selected}
                isLoading={isLoading}
                onToggle={toggle}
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
          <Button disabled={!canSubmit || create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? t('common.loading') : t('chat.create.submit')}
          </Button>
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

function FriendPicker({
  friends,
  selected,
  isLoading,
  onToggle,
  singleSelect,
}: {
  friends: FriendListItem[];
  selected: FriendListItem[];
  isLoading: boolean;
  onToggle: (f: FriendListItem) => void;
  singleSelect?: boolean;
}) {
  const t = useT();
  if (isLoading) {
    return <div className="px-2 py-3 text-sm text-muted-foreground">{t('common.loading')}</div>;
  }
  if (friends.length === 0) {
    return (
      <div className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
        No friends to pick from yet.
      </div>
    );
  }
  return (
    <ul className="-mx-2 max-h-60 overflow-y-auto rounded-md">
      {friends.map((f) => {
        const isSelected = selected.some((s) => s.actor_id === f.actor_id);
        return (
          <li key={f.actor_id}>
            <button
              type="button"
              onClick={() => onToggle(f)}
              className={cn(
                'flex w-full items-center gap-3 rounded-md px-3 py-1.5 text-left transition-colors duration-[var(--duration-fast)] hover:bg-accent/60',
                isSelected && 'bg-primary-soft hover:bg-primary-soft',
              )}
            >
              <Avatar size="sm">
                <AvatarFallback seed={f.actor_id}>{initialsOf(f.display_name)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{f.display_name}</div>
                {f.handle && (
                  <div className="truncate text-xs text-muted-foreground">{f.handle}</div>
                )}
              </div>
              <span
                aria-hidden
                className={cn(
                  'flex h-4 w-4 items-center justify-center rounded-full border',
                  singleSelect ? 'rounded-full' : 'rounded-sm',
                  isSelected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-muted-foreground/30',
                )}
              >
                {isSelected && <Check className="h-3 w-3" />}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

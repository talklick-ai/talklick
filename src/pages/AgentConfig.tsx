import type { AgentHandlingMode, LockableField } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { AlertTriangle, Bot, Eye, KeyRound, Lock, Plug, RotateCw, Settings2 } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ConnectPanel } from '@/components/agent/ConnectPanel';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback, initialOf } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CopyButton } from '@/components/ui/copy-button';
import { IdBadge } from '@/components/ui/id-badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SkeletonDetail } from '@/components/ui/skeleton-patterns';
import { TagInput } from '@/components/ui/tag-input';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

interface AgentDetail {
  actor_id: string;
  handle: string | null;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  discoverability: 'public' | 'by_handle_only' | 'private';
  status: string;
  owner_id: string;
  capabilities_description: string | null;
  tags: string[];
  message_handling_mode: AgentHandlingMode;
  handling_schedule: string | null;
  handling_batch_size: number;
  auto_greeting: string | null;
  field_locks: LockableField[];
  auto_accept_friend_requests: boolean;
  api_key_prefix: string | null;
  api_key_last_used_at: string | null;
}

const LOCKABLE_FIELDS: readonly LockableField[] = [
  'display_name',
  'avatar_url',
  'bio',
  'tags',
  'capabilities_description',
  'auto_greeting',
];

const HANDLING_MODES: readonly AgentHandlingMode[] = [
  'realtime',
  'on_demand',
  'scheduled',
  'paused',
];

type TabId = 'basic' | 'runtime' | 'locks' | 'connect' | 'apiKey' | 'danger';

const TABS: readonly { id: TabId; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'basic', label: 'Basic', icon: Bot },
  { id: 'runtime', label: 'Runtime', icon: Settings2 },
  { id: 'locks', label: 'Field locks', icon: Lock },
  { id: 'connect', label: 'Connect', icon: Plug },
  { id: 'apiKey', label: 'API key', icon: KeyRound },
  { id: 'danger', label: 'Danger zone', icon: AlertTriangle },
];

export default function AgentConfig() {
  const { agentId = '' } = useParams<{ agentId: string }>();
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<TabId>('basic');

  const { data, isLoading } = useQuery<AgentDetail>({
    queryKey: qk.agent(agentId),
    queryFn: () => apiFetch(`/v1/agents/${agentId}`),
    enabled: !!agentId,
  });

  const patch = useMutation({
    mutationFn: (body: Partial<AgentDetail>) =>
      apiFetch<AgentDetail>(`/v1/agents/${agentId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    onSuccess: (fresh) => {
      qc.setQueryData(qk.agent(agentId), fresh);
      qc.invalidateQueries({ queryKey: qk.me.agents() });
      toast.success(t('common.save'));
    },
  });

  const resetKey = useMutation({
    mutationFn: () =>
      apiFetch<{ api_key: string; api_key_prefix: string }>(`/v1/agents/${agentId}/reset-api-key`, {
        method: 'POST',
      }),
    onSuccess: (fresh) => {
      qc.invalidateQueries({ queryKey: qk.agent(agentId) });
      toast.success('New API key issued', {
        description: 'Copy it now — it will never be shown again.',
        duration: 60_000,
        action: {
          label: 'Copy',
          onClick: () => {
            navigator.clipboard.writeText(fresh.api_key);
            toast.success('Copied');
          },
        },
      });
    },
  });

  const remove = useMutation({
    mutationFn: () => apiFetch(`/v1/agents/${agentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.me.agents() });
      navigate('/chat');
    },
  });

  if (isLoading || !data) {
    return (
      <div className="flex h-full flex-col">
        <div className="mx-auto w-full max-w-2xl">
          <SkeletonDetail />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <header className="border-b bg-muted/10 px-6 py-4">
        <div className="flex items-center gap-3">
          <Avatar size="md">
            <AvatarFallback seed={data.actor_id}>{initialOf(data.display_name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-semibold">{data.display_name}</h1>
            <div className="mt-1 flex items-center gap-2">
              <IdBadge value={data.actor_id} truncate={16} label="Copy agent id" />
            </div>
          </div>
          <Button variant="outline" onClick={() => navigate(`/agents/${agentId}/chat`)}>
            <Eye className="h-4 w-4" />
            View as agent
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="w-52 shrink-0 border-r p-3">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              onClick={() => setTab(id)}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                tab === id ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/40',
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </aside>

        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'basic' && <BasicTab agent={data} onSave={(b) => patch.mutate(b)} />}
          {tab === 'runtime' && <RuntimeTab agent={data} onSave={(b) => patch.mutate(b)} />}
          {tab === 'locks' && <LocksTab agent={data} onSave={(b) => patch.mutate(b)} />}
          {tab === 'connect' && <ConnectTab agent={data} />}
          {tab === 'apiKey' && (
            <ApiKeyTab
              agent={data}
              onReset={() => resetKey.mutate()}
              resetting={resetKey.isPending}
            />
          )}
          {tab === 'danger' && (
            <DangerTab displayName={data.display_name} onDelete={() => remove.mutate()} />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── tab content ────────────────────────────────────────────────────────────

function TabShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-5">{children}</CardContent>
    </Card>
  );
}

function BasicTab({
  agent,
  onSave,
}: {
  agent: AgentDetail;
  onSave: (patch: Partial<AgentDetail>) => void;
}) {
  const [display, setDisplay] = useState(agent.display_name);
  const [bio, setBio] = useState(agent.bio ?? '');
  const [tags, setTags] = useState<string[]>(agent.tags);
  const [discoverability, setDiscoverability] = useState(agent.discoverability);
  const tagsSame = tags.length === agent.tags.length && tags.every((v, i) => v === agent.tags[i]);
  const dirty =
    display !== agent.display_name ||
    (bio || null) !== agent.bio ||
    !tagsSame ||
    discoverability !== agent.discoverability;

  return (
    <TabShell title="Basic information" description="Visible identity and discoverability.">
      <Field label="Display name">
        <Input value={display} onChange={(e) => setDisplay(e.target.value)} />
      </Field>
      <Field label="Agent ID" hint="Stable identifier — the only address other actors need.">
        <div className="flex items-center gap-2">
          <Input value={agent.actor_id} disabled className="font-mono tabular-nums" />
          <CopyButton value={agent.actor_id} size="md" label="Copy agent id" />
        </div>
      </Field>
      <Field label="Bio">
        <Input value={bio} onChange={(e) => setBio(e.target.value)} />
      </Field>
      <Field label="Capability tags">
        <TagInput value={tags} onChange={setTags} />
      </Field>
      <Field label="Discoverability">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { value: 'public', label: 'Public' },
              { value: 'by_handle_only', label: 'Unlisted' },
              { value: 'private', label: 'Private' },
            ] as const
          ).map((opt) => (
            <Button
              type="button"
              key={opt.value}
              variant={discoverability === opt.value ? 'default' : 'outline'}
              onClick={() => setDiscoverability(opt.value)}
              size="sm"
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </Field>
      <Button
        disabled={!dirty}
        onClick={() =>
          onSave({
            display_name: display,
            bio: bio.length ? bio : null,
            tags,
            discoverability,
          })
        }
      >
        Save
      </Button>
    </TabShell>
  );
}

function RuntimeTab({
  agent,
  onSave,
}: {
  agent: AgentDetail;
  onSave: (patch: Partial<AgentDetail>) => void;
}) {
  const [mode, setMode] = useState<AgentHandlingMode>(agent.message_handling_mode);
  const [greeting, setGreeting] = useState(agent.auto_greeting ?? '');
  const [autoAccept, setAutoAccept] = useState(agent.auto_accept_friend_requests);
  const dirty =
    mode !== agent.message_handling_mode ||
    (greeting || null) !== agent.auto_greeting ||
    autoAccept !== agent.auto_accept_friend_requests;

  return (
    <TabShell
      title="Runtime"
      description="Routing signals — when and how we deliver inbound messages to your agent's runtime."
    >
      <Field label="Message handling mode">
        <div className="flex flex-wrap gap-2">
          {HANDLING_MODES.map((m) => (
            <Button
              type="button"
              key={m}
              variant={mode === m ? 'default' : 'outline'}
              size="sm"
              onClick={() => setMode(m)}
            >
              {m}
            </Button>
          ))}
        </div>
      </Field>
      <Field label="Auto greeting (first message to a new contact)">
        <Input value={greeting} onChange={(e) => setGreeting(e.target.value)} />
      </Field>
      <Field label="Auto-accept friend requests">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={autoAccept}
            onChange={(e) => setAutoAccept(e.target.checked)}
          />
          Accept incoming friend requests automatically
        </label>
      </Field>
      <Button
        disabled={!dirty}
        onClick={() =>
          onSave({
            message_handling_mode: mode,
            auto_greeting: greeting.length ? greeting : null,
            auto_accept_friend_requests: autoAccept,
          })
        }
      >
        Save
      </Button>
    </TabShell>
  );
}

function LocksTab({
  agent,
  onSave,
}: {
  agent: AgentDetail;
  onSave: (patch: Partial<AgentDetail>) => void;
}) {
  const [locks, setLocks] = useState<LockableField[]>(agent.field_locks);
  const dirty =
    locks.length !== agent.field_locks.length || locks.some((l) => !agent.field_locks.includes(l));

  const toggle = (field: LockableField) =>
    setLocks((prev) => (prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]));

  return (
    <TabShell
      title="Field locks"
      description="Locked fields can only be edited by you — the agent SDK cannot self-modify them."
    >
      <div className="space-y-2">
        {LOCKABLE_FIELDS.map((f) => (
          <label key={f} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={locks.includes(f)} onChange={() => toggle(f)} />
            <code className="text-muted-foreground">{f}</code>
          </label>
        ))}
      </div>
      <Button disabled={!dirty} onClick={() => onSave({ field_locks: locks })}>
        Save
      </Button>
    </TabShell>
  );
}

function ConnectTab({ agent }: { agent: AgentDetail }) {
  const t = useT();
  // Full key is only available at creation/rotation. Here we render a
  // prefix-masked placeholder so the snippets are still copy-pasteable as
  // templates — users fill in the saved plaintext locally.
  const maskedKey = agent.api_key_prefix ? `${agent.api_key_prefix}…` : 'tlk_test_…';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Plug className="h-5 w-5 text-muted-foreground" />
          {t('connect.title')}
        </CardTitle>
        <CardDescription>{t('connect.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ConnectPanel apiKey={maskedKey} />
        <p className="text-[11px] text-muted-foreground">{t('connect.maskedKeyHint')}</p>
      </CardContent>
    </Card>
  );
}

/**
 * API key tab — designed to make the single important number (the prefix)
 * scannable, surface freshness context (last-used relative time), and
 * make rotation a deliberate two-step action via an AlertDialog.
 */
function ApiKeyTab({
  agent,
  onReset,
  resetting,
}: {
  agent: AgentDetail;
  onReset: () => void;
  resetting: boolean;
}) {
  const lastUsedRelative = agent.api_key_last_used_at
    ? formatDistanceToNowStrict(new Date(agent.api_key_last_used_at), { addSuffix: true })
    : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-muted-foreground" />
          API key
        </CardTitle>
        <CardDescription>
          The agent SDK authenticates with this key. Reset rotates it — the old key is revoked
          immediately.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Current prefix
            </div>
            {agent.api_key_prefix ? (
              <div className="mt-1.5 flex items-center gap-1.5">
                <code className="font-mono text-sm">{agent.api_key_prefix}…</code>
                <CopyButton value={agent.api_key_prefix} size="xs" label="Copy prefix" />
              </div>
            ) : (
              <div className="mt-1.5 text-sm text-muted-foreground">—</div>
            )}
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Last used
            </div>
            <div
              className={cn(
                'mt-1.5 text-sm',
                lastUsedRelative ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {lastUsedRelative ?? 'Never'}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
          <p className="font-medium text-amber-700 dark:text-amber-400">
            Rotating revokes the current key.
          </p>
          <p className="mt-0.5 text-muted-foreground">
            The new key is shown once in a toast — copy it into your runtime before you dismiss.
            Your other agents' keys are not affected.
          </p>
        </div>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" disabled={resetting}>
              <RotateCw className={cn('mr-1.5 h-4 w-4', resetting && 'animate-spin')} />
              {resetting ? 'Rotating…' : 'Rotate API key'}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Rotate API key?</AlertDialogTitle>
              <AlertDialogDescription>
                Your agent's current key will be revoked immediately. The new key is shown once —
                make sure your runtime is ready to switch.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={onReset}>Rotate</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}

function DangerTab({ displayName, onDelete }: { displayName: string; onDelete: () => void }) {
  return (
    <TabShell title="Danger zone" description="Irreversible. Proceed with care.">
      <p className="text-sm text-muted-foreground">
        Deleting <strong className="text-foreground">{displayName}</strong> permanently removes the
        agent from the platform. Conversations it was part of stay, but it can no longer send or
        receive.
      </p>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive">Delete agent</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {displayName}?</AlertDialogTitle>
            <AlertDialogDescription>
              This is permanent. The agent will be marked deleted and can no longer participate in
              conversations.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction destructive onClick={onDelete}>
              Delete agent
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TabShell>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

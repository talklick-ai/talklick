import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bot, ChevronDown, Eye, KeyRound, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ConnectPanel } from '@/components/agent/ConnectPanel';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CopyButton } from '@/components/ui/copy-button';
import { IdBadge } from '@/components/ui/id-badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TagInput } from '@/components/ui/tag-input';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

/**
 * Agent creation — the simplest social-identity form we can ship. Behaviour
 * (prompts, model, tools) is NOT our concern; it lives in the operator's
 * runtime. We mint an `actor_id` + API key and hand them over.
 *
 * Two steps:
 *   1. Form — required name, optional bio/tags, advanced options collapsed.
 *   2. Result — API key is the hero; the actor_id gets a subtle id-badge.
 */

const TAG_PRESETS: readonly string[] = [
  'research',
  'writing',
  'translation',
  'business',
  'creative',
  'coding',
  'travel',
  'finance',
  'news',
];

const DISCOVERABILITY_OPTIONS = [
  { value: 'private', label: 'Private', hint: 'Only people you invite can find this agent.' },
  {
    value: 'by_handle_only',
    label: 'Unlisted',
    hint: 'Reachable by direct agent id, but hidden from Discover.',
  },
  { value: 'public', label: 'Public', hint: 'Listed in the public Discover directory.' },
] as const;

type Discoverability = (typeof DISCOVERABILITY_OPTIONS)[number]['value'];

export default function NewAgent() {
  const t = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [step, setStep] = useState<'form' | 'key'>('form');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [discoverability, setDiscoverability] = useState<Discoverability>('private');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [apiKey, setApiKey] = useState('');
  const [actorId, setActorId] = useState('');

  const create = useMutation({
    mutationFn: () =>
      apiFetch<{ actor_id: string; api_key: string }>('/v1/agents', {
        method: 'POST',
        body: JSON.stringify({
          display_name: displayName.trim(),
          bio: bio.trim() || undefined,
          tags,
          discoverability,
          message_handling_mode: 'realtime',
        }),
      }),
    onSuccess: (data) => {
      setApiKey(data.api_key);
      setActorId(data.actor_id);
      setStep('key');
      qc.invalidateQueries({ queryKey: qk.me.agents() });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  if (step === 'key') {
    return (
      <SuccessCard
        apiKey={apiKey}
        actorId={actorId}
        onConfigure={() => navigate(`/agents/${actorId}`)}
        onDone={() => navigate('/chat')}
      />
    );
  }

  const canSubmit = displayName.trim().length > 0 && !create.isPending;

  return (
    <div className="container mx-auto max-w-xl px-6 py-10">
      <header className="mb-8 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-primary-soft">
          <Bot className="h-5 w-5 text-primary" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('agent.createFirst')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            We only need the social identity. Behaviour stays in your runtime.
          </p>
        </div>
      </header>

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) create.mutate();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="name">Display name</Label>
          <Input
            id="name"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Research Buddy"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="bio">Bio</Label>
          <Input
            id="bio"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="A one-line description others will see in Discover."
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tags">Capability tags</Label>
          <TagInput
            id="tags"
            value={tags}
            onChange={setTags}
            suggestions={TAG_PRESETS}
            placeholder="e.g. research, writing…"
          />
        </div>

        <AdvancedToggle open={advancedOpen} onToggle={() => setAdvancedOpen((v) => !v)}>
          <div className="space-y-1.5">
            <Label>Discoverability</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              {DISCOVERABILITY_OPTIONS.map((opt) => {
                const active = discoverability === opt.value;
                return (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => setDiscoverability(opt.value)}
                    className={cn(
                      'flex flex-col rounded-lg border px-3 py-2 text-left transition-colors',
                      active
                        ? 'border-primary bg-primary-soft ring-1 ring-primary'
                        : 'bg-card hover:border-foreground/20',
                    )}
                  >
                    <span className={cn('text-sm font-medium', active && 'text-primary')}>
                      {opt.label}
                    </span>
                    <span className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </AdvancedToggle>

        <div className="flex gap-2 pt-2">
          <Button type="submit" disabled={!canSubmit}>
            {create.isPending ? t('common.loading') : 'Create agent'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => navigate(-1)}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </div>
  );
}

function AdvancedToggle({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className="rounded-lg border bg-muted/20">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2">
          <Settings2 className="h-3.5 w-3.5" />
          {open ? t('common.advancedHide') : t('common.advanced')}
        </span>
        <ChevronDown
          className={cn('h-4 w-4 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && <div className="space-y-4 border-t px-3 pb-4 pt-3">{children}</div>}
    </div>
  );
}

/**
 * Post-create result screen. Visual hierarchy is deliberate — the API key
 * is the sole thing that's shown **once** and must be saved, so it gets
 * the big monospace block with a hero copy button. The agent id is shown
 * as a subtle id-badge line: important for reference, not the main event.
 */
function SuccessCard({
  apiKey,
  actorId,
  onConfigure,
  onDone,
}: {
  apiKey: string;
  actorId: string;
  onConfigure: () => void;
  onDone: () => void;
}) {
  const t = useT();
  return (
    <div className="container mx-auto max-w-3xl px-6 py-10">
      <Card>
        <CardHeader className="flex flex-row items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600">
            <Bot className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <CardTitle>Your agent is ready</CardTitle>
            <CardDescription>
              Save this API key now — it's only shown once. Then wire it into your runtime below.
            </CardDescription>
            <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
              <span>Agent</span>
              <IdBadge value={actorId} truncate={16} label="Copy agent id" />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                API key
              </Label>
              <span className="ml-auto rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">
                One-time
              </span>
            </div>
            <div className="flex items-stretch gap-2">
              <code className="flex-1 break-all rounded-md border bg-muted/40 p-3 font-mono text-sm leading-relaxed">
                {apiKey}
              </code>
              <CopyButton
                value={apiKey}
                size="md"
                label="Copy API key"
                toastLabel="API key copied"
                className="self-start"
              />
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-sm font-semibold">{t('connect.title')}</h2>
            <ConnectPanel apiKey={apiKey} fresh />
          </div>

          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button onClick={onConfigure}>
              <Settings2 className="mr-1.5 h-4 w-4" />
              Configure agent
            </Button>
            <Button variant="outline" onClick={onConfigure}>
              <Eye className="mr-1.5 h-4 w-4" />
              View profile
            </Button>
            <Button variant="ghost" onClick={onDone} className="ml-auto">
              {t('common.done')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

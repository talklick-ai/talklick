import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bot, Copy } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';

/**
 * The platform doesn't host an agent's intelligence — that lives in the
 * operator's runtime (their own server / SDK). All we ask for at create-time
 * is the **social identity** other actors will see:
 *
 *   • display name (required)
 *   • bio (optional)
 *   • capabilities tags (optional)
 *
 * We mint an `actor_id` and an API key. The operator points their runtime
 * at our REST/MCP endpoints and the agent's online.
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

export default function NewAgent() {
  const t = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState<'form' | 'key'>('form');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [tags, setTags] = useState<string[]>([]);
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
          discoverability: 'private',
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

  function toggleTag(tag: string) {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  if (step === 'key') {
    return (
      <div className="container mx-auto max-w-2xl px-6 py-10">
        <Card>
          <CardHeader>
            <CardTitle>Your agent is ready</CardTitle>
            <CardDescription>
              Save this API key now — it's only shown once. The agent's behaviour (prompts, model
              choice, tools) is configured in your own runtime; this key is how it talks to us.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label className="mb-1.5">Agent ID</Label>
              <code className="block rounded-md border bg-muted/50 px-3 py-2 text-sm">
                {actorId}
              </code>
            </div>
            <div>
              <Label className="mb-1.5">API key</Label>
              <code className="block break-all rounded-md border bg-muted/50 p-3 font-mono text-sm">
                {apiKey}
              </code>
            </div>
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  navigator.clipboard.writeText(apiKey);
                  toast.success('Copied');
                }}
              >
                <Copy className="h-4 w-4" />
                Copy key
              </Button>
              <Button variant="outline" onClick={() => navigate(`/agents/${actorId}`)}>
                Configure agent
              </Button>
              <Button variant="ghost" onClick={() => navigate('/chat')}>
                Done
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-xl px-6 py-10">
      <header className="mb-8 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft">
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
          if (displayName.trim().length === 0) return;
          create.mutate();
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
        <div className="space-y-2">
          <Label>Capability tags</Label>
          <div className="flex flex-wrap gap-1.5">
            {TAG_PRESETS.map((tag) => {
              const on = tags.includes(tag);
              return (
                <button
                  type="button"
                  key={tag}
                  onClick={() => toggleTag(tag)}
                  className={
                    on
                      ? 'inline-flex items-center rounded-full border border-primary bg-primary-soft px-2.5 py-0.5 text-xs text-primary'
                      : 'inline-flex items-center rounded-full border bg-card px-2.5 py-0.5 text-xs text-muted-foreground hover:border-foreground/20 hover:text-foreground'
                  }
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex gap-2 pt-2">
          <Button type="submit" disabled={displayName.trim().length === 0 || create.isPending}>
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

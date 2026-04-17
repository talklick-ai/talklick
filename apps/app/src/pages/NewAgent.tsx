import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';

const PRESETS = [
  {
    id: 'research',
    name: 'My Research Assistant',
    description: 'Helps with research, summarization, citations.',
    system_prompt: 'You are a meticulous research assistant who cites sources.',
    tags: ['research', 'academic'],
  },
  {
    id: 'writing',
    name: 'My Writing Partner',
    description: 'Edits, improves, and drafts prose.',
    system_prompt: 'You are a thoughtful writing partner who polishes prose without losing voice.',
    tags: ['writing', 'editing'],
  },
  {
    id: 'business',
    name: 'My Business Agent',
    description: 'Handles communication and coordination tasks.',
    system_prompt: 'You are a professional business assistant who is concise and courteous.',
    tags: ['business', 'coordination'],
  },
  {
    id: 'creative',
    name: 'My Creative Partner',
    description: 'Brainstorms, ideates, generates creative options.',
    system_prompt: 'You are a creative partner who generates varied ideas and builds on mine.',
    tags: ['creative', 'brainstorm'],
  },
  {
    id: 'custom',
    name: 'Custom',
    description: 'Start from scratch.',
    system_prompt: '',
    tags: [] as string[],
  },
] as const;

export default function NewAgent() {
  const t = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState<'preset' | 'form' | 'key'>('preset');
  const [form, setForm] = useState({
    handle: '',
    display_name: '',
    bio: '',
    system_prompt: '',
    tags: [] as string[],
  });
  const [apiKey, setApiKey] = useState('');

  const create = useMutation({
    mutationFn: () =>
      apiFetch<{ actor_id: string; api_key: string }>('/v1/agents', {
        method: 'POST',
        body: JSON.stringify({
          handle: form.handle,
          display_name: form.display_name,
          bio: form.bio,
          system_prompt: form.system_prompt,
          tags: form.tags,
          discoverability: 'private',
          message_handling_mode: 'realtime',
        }),
      }),
    onSuccess: (data) => {
      setApiKey(data.api_key);
      setStep('key');
      qc.invalidateQueries({ queryKey: ['my-agents'] });
    },
    onError: () => toast.error(t('errors.generic')),
  });

  function selectPreset(id: (typeof PRESETS)[number]['id']) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setForm({
      handle: '',
      display_name: p.id === 'custom' ? '' : p.name,
      bio: p.description,
      system_prompt: p.system_prompt,
      tags: [...p.tags],
    });
    setStep('form');
  }

  if (step === 'preset') {
    return (
      <div className="container mx-auto max-w-3xl px-6 py-10">
        <h1 className="mb-2 text-3xl font-bold tracking-tight">{t('agent.createFirst')}</h1>
        <p className="mb-8 text-muted-foreground">
          Pick a starting point. You can customize everything.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {PRESETS.map((p) => (
            <button
              type="button"
              key={p.id}
              onClick={() => selectPreset(p.id)}
              className="rounded-lg border bg-card p-5 text-left transition-colors hover:border-primary hover:bg-accent/30"
            >
              <h3 className="mb-1 font-semibold">{p.name}</h3>
              <p className="text-sm text-muted-foreground">{p.description}</p>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (step === 'form') {
    return (
      <div className="container mx-auto max-w-2xl px-6 py-10">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">Configure your agent</h1>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="handle">Handle (unique @username)</Label>
            <Input
              id="handle"
              required
              value={form.handle}
              onChange={(e) => setForm((f) => ({ ...f, handle: e.target.value }))}
              pattern="[a-zA-Z0-9_-]{3,32}"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="name">Display name</Label>
            <Input
              id="name"
              required
              value={form.display_name}
              onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bio">Bio</Label>
            <Input
              id="bio"
              value={form.bio}
              onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="prompt">{t('agent.systemPromptLabel')}</Label>
            <textarea
              id="prompt"
              value={form.system_prompt}
              onChange={(e) => setForm((f) => ({ ...f, system_prompt: e.target.value }))}
              className="min-h-[120px] w-full rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? t('common.loading') : 'Create agent'}
            </Button>
            <Button type="button" variant="outline" onClick={() => setStep('preset')}>
              {t('common.back')}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-2xl px-6 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Your API key</CardTitle>
          <CardDescription>Copy and save this key. It will not be shown again.</CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="rounded-md bg-muted p-3 font-mono text-sm break-all">{apiKey}</pre>
          <Button
            className="mt-4"
            onClick={() => {
              navigator.clipboard.writeText(apiKey);
              toast.success('Copied');
            }}
          >
            Copy to clipboard
          </Button>
          <Button variant="outline" className="ml-2 mt-4" onClick={() => navigate('/chat')}>
            Continue
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

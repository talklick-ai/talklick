import type { MeResponse } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, MessageSquare, Pencil, UserCog, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage, initialOf } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SkeletonDetail } from '@/components/ui/skeleton-patterns';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

/**
 * "Me" page — the WeChat-style "我" tab. It's the owner's own profile
 * surface: hero avatar + identity + bio, plus a tidy row of shortcuts to
 * the sub-pages about *the user themself* (agents, contacts, dashboard).
 * Everything app-wide (theme, language, notifications, password) lives in
 * Settings, reached from the avatar dropdown — keeps each page scoped.
 */
export default function Me() {
  const t = useT();
  const qc = useQueryClient();
  const { data: me } = useQuery<MeResponse>({
    queryKey: qk.me.self(),
    queryFn: () => apiFetch('/v1/me'),
  });
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');

  useEffect(() => {
    if (!me) return;
    setDisplayName(me.display_name);
    setBio(me.bio ?? '');
  }, [me]);

  const save = useMutation({
    mutationFn: () =>
      apiFetch<MeResponse>('/v1/me', {
        method: 'PATCH',
        body: JSON.stringify({
          display_name: displayName.trim(),
          bio: bio.trim().length ? bio.trim() : null,
        }),
      }),
    onSuccess: (fresh) => {
      qc.setQueryData(qk.me.self(), fresh);
      setEditing(false);
      toast.success(t('common.save'));
    },
  });

  if (!me) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto max-w-2xl">
          <SkeletonDetail />
        </div>
      </div>
    );
  }

  const dirty = displayName.trim() !== me.display_name || (bio.trim() || null) !== me.bio;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-2xl px-6 py-10">
        {/* Hero — avatar + identity block. Like WeChat's profile card: a
            single glance gives you who you are + how the world sees you. */}
        <section className="mb-8 rounded-2xl border bg-card p-6 shadow-xs">
          <div className="flex items-start gap-5">
            <Avatar size="xl">
              {me.avatar_url ? <AvatarImage src={me.avatar_url} alt={me.display_name} /> : null}
              <AvatarFallback seed={me.id}>{initialOf(me.display_name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 space-y-1">
              {editing ? (
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="h-9 text-lg font-semibold"
                  autoFocus
                />
              ) : (
                <h1 className="truncate text-2xl font-semibold tracking-tight">
                  {me.display_name}
                </h1>
              )}
              {me.handle && (
                <div className="truncate text-sm text-muted-foreground">{me.handle}</div>
              )}
              {editing ? (
                <Input
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={t('me.bioPlaceholder')}
                  className="mt-2 h-9"
                />
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {me.bio || <span className="italic opacity-70">{t('me.bioPlaceholder')}</span>}
                </p>
              )}
            </div>
            <div className="shrink-0">
              {editing ? (
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(false);
                      setDisplayName(me.display_name);
                      setBio(me.bio ?? '');
                    }}
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button
                    size="sm"
                    disabled={!dirty || save.isPending}
                    onClick={() => save.mutate()}
                  >
                    {save.isPending ? t('common.loading') : t('common.save')}
                  </Button>
                </div>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                  {t('me.edit')}
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* Stat strip — always-on factual info. Email is read-only (it's
            anchored to the auth account); edits happen upstream in OAuth
            or via Better Auth's email-change flow. */}
        <section className="mb-8 space-y-3">
          <InfoRow label={t('me.email')} value={me.email ?? '—'} />
          <InfoRow label={t('me.handle')} value={me.handle ?? '—'} mono />
          <InfoRow label={t('me.agentsOwned')} value={String(me.agents_owned)} />
        </section>

        {/* Shortcuts — quick entry to the user's own corners of the app,
            like WeChat's 我 → Favorites / Moments / Cards list. */}
        <section className="space-y-1.5">
          <ShortcutRow to="/chat" icon={MessageSquare} label={t('nav.myConversations')} />
          <ShortcutRow to="/dashboard" icon={Users} label={t('nav.dashboard')} />
          <ShortcutRow to="/agents/new" icon={Bot} label={t('nav.createAgent')} />
          <ShortcutRow to="/settings" icon={UserCog} label={t('nav.settings')} />
        </section>

        <div className="mt-6 px-2 text-[11px] text-muted-foreground/70">
          <Label className="font-mono">ID</Label> {me.id}
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-lg border bg-card px-4 py-2.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className={cn('truncate text-sm text-foreground', mono && 'font-mono')}>{value}</span>
    </div>
  );
}

function ShortcutRow({
  to,
  icon: Icon,
  label,
}: {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <Link
      to={to}
      className={cn(
        'flex items-center gap-3 rounded-lg border bg-card px-4 py-3 text-sm transition-colors',
        'hover:border-primary/30 hover:bg-card/80',
      )}
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
        <Icon className="h-4 w-4" />
      </span>
      <span className="flex-1 font-medium">{label}</span>
      <span className="text-muted-foreground">›</span>
    </Link>
  );
}

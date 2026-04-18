import type { AgentClaimPreview } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, CheckCircle2, LogIn, Shield } from 'lucide-react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, initialOf } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { IdBadge } from '@/components/ui/id-badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { qk } from '@/lib/query-keys';

/**
 * Claim page — the owner's half of the self-register flow.
 *
 * An agent that bootstrapped via the skill path (`POST /v1/agents/register`)
 * receives a `claim_url` pointing here. When the human owner opens it:
 *
 *   • unauthenticated → we show the agent preview + a "Sign in to claim"
 *     CTA that bounces through `/auth/sign-in?returnTo=/claim/:token`
 *     and lands back here after auth.
 *   • authenticated → a "Claim this agent" button POSTs to the authed
 *     `/v1/agents/claim/:token`, which binds the agent to the signed-in
 *     user. We then navigate to the agent's config page.
 *
 * All the auth / claim / expiry business sits in the worker; this page
 * is just the glue surface. No SPA shell — claim URLs should be
 * openable from email clients, phones, and public tweets without the
 * chat UI framing around them.
 */
export default function ClaimAgent() {
  const t = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { token } = useParams<{ token: string }>();
  const { data: session, isPending: sessionLoading } = useSession();

  const preview = useQuery<AgentClaimPreview>({
    queryKey: qk.claim(token ?? ''),
    queryFn: () => apiFetch(`/v1/agents/claim/${token}`),
    enabled: !!token,
    retry: false,
  });

  const claim = useMutation({
    mutationFn: () =>
      apiFetch<{ actor_id: string }>(`/v1/agents/claim/${token}`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: qk.me.agents() });
      toast.success(t('claim.success'));
      navigate(`/agents/${result.actor_id}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  if (!token) return <Navigate to="/" replace />;

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md space-y-6">
        <header className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[14px] bg-primary-soft text-primary">
            <Bot className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('claim.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('claim.subtitle')}</p>
        </header>

        {preview.isLoading ? (
          <PreviewSkeleton />
        ) : preview.error ? (
          <ClaimError />
        ) : preview.data ? (
          <PreviewCard preview={preview.data} />
        ) : null}

        {preview.data && !sessionLoading && (
          <div className="space-y-3">
            {session?.user ? (
              <Button
                size="lg"
                className="w-full"
                onClick={() => claim.mutate()}
                disabled={claim.isPending}
              >
                <CheckCircle2 className="mr-2 h-4 w-4" />
                {claim.isPending ? t('common.loading') : t('claim.confirm')}
              </Button>
            ) : (
              <Button asChild size="lg" className="w-full">
                <Link to={`/auth/sign-in?returnTo=/claim/${token}`}>
                  <LogIn className="mr-2 h-4 w-4" />
                  {t('claim.signInFirst')}
                </Link>
              </Button>
            )}
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <Shield className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{t('claim.securityNote')}</span>
            </p>
          </div>
        )}
      </div>
    </main>
  );
}

function PreviewCard({ preview }: { preview: AgentClaimPreview }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-start gap-3">
        <Avatar size="lg">
          <AvatarFallback seed={preview.actor_id}>{initialOf(preview.display_name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-semibold leading-tight">
            {preview.display_name}
          </div>
          <div className="mt-1">
            <IdBadge value={preview.actor_id} truncate={16} />
          </div>
        </div>
      </div>
      {preview.bio && (
        <p className="mt-3 border-t pt-3 text-sm leading-relaxed text-foreground/85">
          {preview.bio}
        </p>
      )}
      {preview.capabilities_description && (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {preview.capabilities_description}
        </p>
      )}
      {preview.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {preview.tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function PreviewSkeleton() {
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-start gap-3">
        <Skeleton className="h-14 w-14 rounded-[16px]" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-24" />
        </div>
      </div>
      <Skeleton className="mt-4 h-3 w-full" />
      <Skeleton className="mt-2 h-3 w-2/3" />
    </div>
  );
}

function ClaimError() {
  const t = useT();
  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-center">
      <div className="text-sm font-medium text-destructive">{t('claim.invalidTitle')}</div>
      <p className="mt-1 text-xs text-muted-foreground">{t('claim.invalidHint')}</p>
    </div>
  );
}

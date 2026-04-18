import { type FormEvent, useEffect, useRef, useState, useTransition } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { authClient, useSession } from '@/lib/auth';

export default function SignIn() {
  const t = useT();
  const navigate = useNavigate();
  const { data: session } = useSession();
  const [pending, startTransition] = useTransition();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();

  // Lock the "already-signed-in → bounce to /chat" behaviour off for the
  // entire lifetime of this mount when we arrived with `?expired=1`.
  // Better Auth's cookie cache can keep returning a *looks-valid* session
  // for up to `cookieCache.maxAge` seconds even after a POST /sign-out —
  // without this lock we'd ping-pong between /chat and /auth/sign-in forever
  // while the cache drains. Captured with useState so the initial URL is
  // what matters; the effect below strips the param and the lock stays on.
  const [skipAutoRedirect] = useState(() => searchParams.get('expired') === '1');
  const expiredHandled = useRef(false);

  // `returnTo` lets deep-linked pages (e.g. /claim/:token) bounce through
  // sign-in and land back where they came from once authenticated. We only
  // honour **relative** targets to avoid open-redirect abuse — attackers
  // can't smuggle `returnTo=https://evil.example` through the URL bar.
  const rawReturnTo = searchParams.get('returnTo');
  const returnTo = rawReturnTo?.startsWith('/') ? rawReturnTo : null;
  const landingPath = returnTo ?? '/chat';

  useEffect(() => {
    if (skipAutoRedirect) return;
    if (session?.session) navigate(landingPath, { replace: true });
  }, [skipAutoRedirect, session, navigate, landingPath]);

  // On arrival with ?expired=1: surface the toast + proactively clear the
  // client session state (nanostore + trigger Better Auth's cookie-expiring
  // sign-out) so the form takes a fresh credential even if the server-side
  // sign-out in `apiFetch` already ran but the cookie cache hadn't flushed.
  useEffect(() => {
    if (!skipAutoRedirect || expiredHandled.current) return;
    expiredHandled.current = true;
    toast.info(t('auth.sessionExpired'));
    void authClient.signOut().catch(() => undefined);
    const next = new URLSearchParams(searchParams);
    next.delete('expired');
    setSearchParams(next, { replace: true });
  }, [skipAutoRedirect, searchParams, setSearchParams, t]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const { error } = await authClient.signIn.email({ email, password });
      if (error) {
        toast.error(error.message ?? t('errors.generic'));
        return;
      }
      navigate(landingPath);
    });
  }

  async function socialSignIn(provider: 'google' | 'github') {
    const { error } = await authClient.signIn.social({ provider, callbackURL: landingPath });
    if (error) toast.error(error.message ?? t('errors.generic'));
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold">{t('auth.signIn')}</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">{t('auth.email')}</Label>
            {/* `name` + `autoComplete` both matter for Safari + 1Password —
                Chrome is happy with autocomplete alone, but the WebKit
                heuristic weights `name="email"` heavily when deciding
                whether to offer a saved credential. */}
            <Input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="password">{t('auth.password')}</Label>
              <Link
                to="/auth/forgot-password"
                className="text-xs font-medium text-primary hover:underline"
              >
                {t('auth.forgotPassword')}
              </Link>
            </div>
            <Input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <Button type="submit" disabled={pending} className="w-full">
            {pending ? t('common.loading') : t('auth.signIn')}
          </Button>
        </form>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">or</span>
          </div>
        </div>

        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => socialSignIn('google')}
          >
            {t('auth.continueWithGoogle')}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => socialSignIn('github')}
          >
            {t('auth.continueWithGitHub')}
          </Button>
        </div>

        <p className="text-center text-sm text-muted-foreground">
          {t('auth.noAccount')}{' '}
          <Link to="/auth/sign-up" className="font-medium text-primary hover:underline">
            {t('auth.signUp')}
          </Link>
        </p>
      </div>
    </main>
  );
}

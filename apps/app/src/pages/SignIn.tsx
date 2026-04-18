import { type FormEvent, useEffect, useState, useTransition } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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

  useEffect(() => {
    if (session?.session) navigate('/chat', { replace: true });
  }, [session, navigate]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const { error } = await authClient.signIn.email({ email, password });
      if (error) {
        toast.error(error.message ?? t('errors.generic'));
        return;
      }
      navigate('/chat');
    });
  }

  async function socialSignIn(provider: 'google' | 'github') {
    const { error } = await authClient.signIn.social({ provider, callbackURL: '/chat' });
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
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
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

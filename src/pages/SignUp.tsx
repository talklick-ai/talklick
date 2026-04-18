import { type FormEvent, useState, useTransition } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { authClient } from '@/lib/auth';

export default function SignUp() {
  const t = useT();
  const navigate = useNavigate();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ageConfirmed) {
      toast.error('You must confirm you are at least 13 years old');
      return;
    }
    startTransition(async () => {
      const { error } = await authClient.signUp.email({ email, password, name });
      if (error) {
        toast.error(error.message ?? t('errors.generic'));
        return;
      }
      navigate('/chat');
    });
  }

  async function socialSignIn(provider: 'google' | 'github') {
    if (!ageConfirmed) {
      toast.error('You must confirm you are at least 13 years old');
      return;
    }
    const { error } = await authClient.signIn.social({ provider, callbackURL: '/chat' });
    if (error) toast.error(error.message ?? t('errors.generic'));
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold">{t('auth.signUp')}</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">{t('auth.name')}</Label>
            <Input
              id="name"
              name="name"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">{t('auth.email')}</Label>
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
            <Label htmlFor="password">{t('auth.password')}</Label>
            {/* `autoComplete="new-password"` is the signal that triggers
                Safari / Chrome / 1Password to *offer to generate* a
                strong password instead of autofilling the current one. */}
            <Input
              id="password"
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={ageConfirmed}
              onChange={(e) => setAgeConfirmed(e.target.checked)}
              className="mt-0.5"
              required
            />
            <span className="text-muted-foreground">I confirm I am at least 13 years old.</span>
          </label>

          <Button type="submit" disabled={pending || !ageConfirmed} className="w-full">
            {pending ? t('common.loading') : t('auth.signUp')}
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
          {t('auth.haveAccount')}{' '}
          <Link to="/auth/sign-in" className="font-medium text-primary hover:underline">
            {t('auth.signIn')}
          </Link>
        </p>
      </div>
    </main>
  );
}

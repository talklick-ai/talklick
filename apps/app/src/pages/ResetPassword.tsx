import { type FormEvent, useState, useTransition } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { authClient } from '@/lib/auth';

/**
 * Completes the reset flow: user lands here from the emailed URL, which
 * carries `?token=…`. Better Auth's `resetPassword` verifies and rotates
 * the credential; success redirects to sign-in.
 */
export default function ResetPassword() {
  const t = useT();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const token = search.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pending, startTransition] = useTransition();

  const invalid = token.length === 0;
  const mismatch = confirm.length > 0 && password !== confirm;
  const tooShort = password.length > 0 && password.length < 8;
  const canSubmit = !invalid && !mismatch && !tooShort && password.length >= 8;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    startTransition(async () => {
      const { error } = await authClient.resetPassword({ newPassword: password, token });
      if (error) {
        toast.error(error.message ?? t('errors.generic'));
        return;
      }
      toast.success(t('auth.reset.done'));
      navigate('/auth/sign-in');
    });
  }

  if (invalid) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm space-y-5 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">{t('auth.reset.invalidTitle')}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t('auth.reset.invalidMessage')}
          </p>
          <Button asChild variant="outline">
            <Link to="/auth/forgot-password">{t('auth.forgot.title')}</Link>
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">{t('auth.reset.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('auth.reset.subtitle')}</p>
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pw">{t('auth.reset.newPassword')}</Label>
            <Input
              id="pw"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={tooShort}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw2">{t('auth.reset.confirmPassword')}</Label>
            <Input
              id="pw2"
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              aria-invalid={mismatch}
            />
            {mismatch && (
              <p className="text-[11px] text-destructive">
                {t('settings.security.confirmMismatch')}
              </p>
            )}
          </div>
          <Button type="submit" disabled={!canSubmit || pending} className="w-full">
            {pending ? t('common.loading') : t('auth.reset.submit')}
          </Button>
        </form>
      </div>
    </main>
  );
}

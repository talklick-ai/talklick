import { type FormEvent, useState, useTransition } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { authClient } from '@/lib/auth';

/**
 * Request a password-reset email. Better Auth handles token generation and
 * our `sendResetPassword` callback delivers the URL. Until an email provider
 * is wired, the URL is logged — use `wrangler tail` (or Workers Logs) to
 * find it in dev.
 */
export default function ForgotPassword() {
  const t = useT();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      // Always show the same "sent" screen regardless of whether the email
      // exists — don't leak user enumeration.
      const { error } = await authClient.forgetPassword({
        email,
        redirectTo: '/auth/reset-password',
      });
      if (error) {
        toast.error(error.message ?? t('errors.generic'));
        return;
      }
      setSent(true);
    });
  }

  if (sent) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm space-y-5 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">{t('auth.forgot.checkEmail')}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t('auth.forgot.sentMessage', { email })}
          </p>
          <Button variant="outline" asChild>
            <Link to="/auth/sign-in">{t('common.back')}</Link>
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">{t('auth.forgot.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('auth.forgot.subtitle')}</p>
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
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
          <Button type="submit" disabled={pending || email.length === 0} className="w-full">
            {pending ? t('common.loading') : t('auth.forgot.submit')}
          </Button>
        </form>
        <p className="text-center text-sm text-muted-foreground">
          <Link to="/auth/sign-in" className="font-medium text-primary hover:underline">
            {t('common.back')}
          </Link>
        </p>
      </div>
    </main>
  );
}

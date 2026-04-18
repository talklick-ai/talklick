import type { MeResponse } from '@shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useTheme } from '@/components/theme-provider';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LOCALES, type Locale, useT, useTranslation } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { authClient } from '@/lib/auth';
import {
  currentPermission,
  currentSubscription,
  isPushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from '@/lib/push';
import { qk } from '@/lib/query-keys';

/**
 * Application-level preferences. The user's own identity (display name,
 * bio, handle, avatar) lives on the Me page (`/me`) — this page is for
 * things that don't belong on a public profile: appearance, language,
 * notifications, security.
 */
export default function Settings() {
  const t = useT();
  const { locale, setLocale } = useTranslation();
  const { theme, setTheme } = useTheme();

  const { data: me } = useQuery<MeResponse>({
    queryKey: qk.me.self(),
    queryFn: () => apiFetch('/v1/me'),
  });

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-2xl px-6 py-10">
        <h1 className="mb-6 text-2xl font-semibold tracking-tight">{t('nav.settings')}</h1>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('settings.appearance.title')}</CardTitle>
              <CardDescription>{t('settings.appearance.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex gap-2">
                {(['light', 'dark', 'system'] as const).map((opt) => (
                  <Button
                    key={opt}
                    variant={theme === opt ? 'default' : 'outline'}
                    onClick={() => setTheme(opt)}
                  >
                    {t(`theme.${opt}`)}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('settings.language.title')}</CardTitle>
              <CardDescription>{t('settings.language.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex gap-2">
                {LOCALES.map((l) => (
                  <Button
                    key={l}
                    variant={locale === l ? 'default' : 'outline'}
                    onClick={() => setLocale(l as Locale)}
                  >
                    {l === 'en' ? 'English' : '中文'}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>

          <NotificationsCard />

          {/* OAuth-only accounts have no password on file, so there's
              nothing to change. Hide the form entirely rather than surface
              a confusing "current password" field they could never fill. */}
          {me?.has_password && <ChangePasswordCard />}

          {me && !me.has_password && (
            <Card>
              <CardHeader>
                <CardTitle>{t('settings.security.title')}</CardTitle>
                <CardDescription>{t('settings.security.oauthOnly')}</CardDescription>
              </CardHeader>
            </Card>
          )}

          {me && <DangerZoneCard me={me} />}
        </div>
      </div>
    </div>
  );
}

/**
 * Account deletion — terminal, destructive, irreversible. We gate it
 * behind a type-to-confirm dialog (user must type their handle or email
 * verbatim) so a stray click can never wipe the account. On success, the
 * server:
 *   • retires every owned agent (revokes API keys, scrubs profiles,
 *     severs friendships),
 *   • scrubs this actor to a "Deleted account" tombstone,
 *   • hard-cleans friendships / friend-requests / reactions / pushes,
 *   • transfers group ownership to the earliest-joined admin (dissolves
 *     single-member groups),
 *   • invalidates every Better Auth session for this user.
 * We then sign out locally and route to `/auth/sign-in`.
 */
function DangerZoneCard({ me }: { me: MeResponse }) {
  const t = useT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');

  // Type-to-confirm token: handle first (stable, low-ambiguity), else
  // email (always present for credential accounts). Lowercased
  // comparison — users shouldn't fail on a caps-lock typo.
  const confirmToken = (me.handle ?? me.email ?? '').replace(/^@/, '').toLowerCase();
  const canConfirm = confirmToken.length > 0 && confirmInput.trim().toLowerCase() === confirmToken;

  const del = useMutation({
    mutationFn: () => apiFetch('/v1/me', { method: 'DELETE' }),
    onSuccess: async () => {
      // Local session cookie is already invalid server-side; signOut()
      // also clears client state (query cache, BA session hook, etc.).
      await authClient.signOut().catch(() => {});
      navigate('/auth/sign-in', { replace: true });
      toast.success(t('settings.dangerZone.deleted'));
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="text-destructive">{t('settings.dangerZone.title')}</CardTitle>
        <CardDescription>{t('settings.dangerZone.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="destructive" onClick={() => setOpen(true)}>
          {t('settings.dangerZone.deleteButton')}
        </Button>
      </CardContent>

      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setConfirmInput('');
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('settings.dangerZone.confirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.dangerZone.confirmBody', { token: confirmToken })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="delete-confirm">
              {t('settings.dangerZone.confirmInputLabel', { token: confirmToken })}
            </Label>
            <Input
              id="delete-confirm"
              autoFocus
              autoComplete="off"
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              placeholder={confirmToken}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!canConfirm || del.isPending}
              onClick={() => del.mutate()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {del.isPending ? t('common.loading') : t('settings.dangerZone.confirmButton')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/**
 * Authenticated password change. Requires the current password as a second
 * factor so a stolen session can't silently rotate the account credential.
 * `revokeOtherSessions` kills any lingering sessions on other devices the
 * moment the new password takes effect — defensive default.
 */
function ChangePasswordCard() {
  const t = useT();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');

  const change = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.changePassword({
        currentPassword: current,
        newPassword: next,
        revokeOtherSessions: true,
      });
      if (error) throw new Error(error.message ?? t('errors.generic'));
    },
    onSuccess: () => {
      setCurrent('');
      setNext('');
      setConfirm('');
      toast.success(t('settings.security.passwordChanged'));
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  const canSubmit = current.length > 0 && next.length >= 8 && next === confirm && !change.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.security.title')}</CardTitle>
        <CardDescription>{t('settings.security.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) change.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="pw-current">{t('settings.security.currentPassword')}</Label>
            <Input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw-new">{t('settings.security.newPassword')}</Label>
            <Input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              {t('settings.security.passwordHint')}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw-confirm">{t('settings.security.confirmPassword')}</Label>
            <Input
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              aria-invalid={confirm.length > 0 && confirm !== next}
            />
            {confirm.length > 0 && confirm !== next && (
              <p className="text-[11px] text-destructive">
                {t('settings.security.confirmMismatch')}
              </p>
            )}
          </div>
          <Button type="submit" disabled={!canSubmit}>
            {change.isPending ? t('common.loading') : t('settings.security.changeButton')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * Enable desktop + mobile push notifications.
 *
 * The browser's permission dialog is user-initiated (button click) — we
 * never prompt on page load. On iOS, Push only works for PWAs (16.4+), so
 * unsupported-browser users see an explanation instead of a button.
 */
function NotificationsCard() {
  const t = useT();
  const supported = isPushSupported();
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    supported ? currentPermission() : 'denied',
  );
  const [subscribed, setSubscribed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!supported) {
      setSubscribed(false);
      return;
    }
    currentSubscription().then((s) => setSubscribed(!!s));
  }, [supported]);

  const enable = useMutation({
    mutationFn: async () => {
      const r = await subscribeToPush();
      if (!r.ok) {
        if (r.reason === 'denied') throw new Error(t('settings.notifications.denied'));
        if (r.reason === 'unsupported') throw new Error(t('settings.notifications.unsupported'));
        throw new Error(t('errors.generic'));
      }
    },
    onSuccess: () => {
      setPermission(currentPermission());
      setSubscribed(true);
      toast.success(t('settings.notifications.enabled'));
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t('errors.generic')),
  });

  const disable = useMutation({
    mutationFn: () => unsubscribeFromPush(),
    onSuccess: () => {
      setSubscribed(false);
      toast.success(t('settings.notifications.disabled'));
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.notifications.title')}</CardTitle>
        <CardDescription>{t('settings.notifications.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!supported ? (
          <p className="text-sm text-muted-foreground">{t('settings.notifications.unsupported')}</p>
        ) : permission === 'denied' ? (
          <p className="text-sm text-muted-foreground">{t('settings.notifications.denied')}</p>
        ) : subscribed ? (
          <div className="flex items-center gap-3">
            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            <span className="text-sm">{t('settings.notifications.activeHint')}</span>
            <Button
              variant="outline"
              size="sm"
              className="ml-auto"
              disabled={disable.isPending}
              onClick={() => disable.mutate()}
            >
              {disable.isPending ? t('common.loading') : t('settings.notifications.disableButton')}
            </Button>
          </div>
        ) : (
          <Button disabled={enable.isPending} onClick={() => enable.mutate()}>
            {enable.isPending ? t('common.loading') : t('settings.notifications.enableButton')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

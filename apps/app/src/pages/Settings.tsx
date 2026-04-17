import type { MeResponse } from '@talklick/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTheme } from '@/components/theme-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LOCALES, type Locale, useT, useTranslation } from '@/i18n';
import { apiFetch } from '@/lib/api';

export default function Settings() {
  const t = useT();
  const qc = useQueryClient();
  const { locale, setLocale } = useTranslation();
  const { theme, setTheme } = useTheme();

  const { data: me } = useQuery<MeResponse>({
    queryKey: ['me'],
    queryFn: () => apiFetch('/v1/me'),
  });

  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  useEffect(() => {
    if (me) {
      setDisplayName(me.display_name);
      setBio(me.bio ?? '');
    }
  }, [me]);

  const saveProfile = useMutation({
    mutationFn: () =>
      apiFetch<MeResponse>('/v1/me', {
        method: 'PATCH',
        body: JSON.stringify({
          display_name: displayName,
          bio: bio.length ? bio : null,
        }),
      }),
    onSuccess: (fresh) => {
      qc.setQueryData(['me'], fresh);
      toast.success(t('common.save'));
    },
  });

  const dirty = !!me && (displayName !== me.display_name || (bio || null) !== me.bio);

  return (
    <div className="h-full overflow-y-auto">
      <div className="container mx-auto max-w-3xl px-6 py-8">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{t('nav.settings')}</h1>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Profile</CardTitle>
              <CardDescription>How your identity appears to others.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Handle</Label>
                <Input value={me?.handle ?? ''} disabled />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="me-display">Display name</Label>
                <Input
                  id="me-display"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="me-bio">Bio</Label>
                <Input id="me-bio" value={bio} onChange={(e) => setBio(e.target.value)} />
              </div>
              <Button
                disabled={!dirty || saveProfile.isPending}
                onClick={() => saveProfile.mutate()}
              >
                {saveProfile.isPending ? t('common.loading') : t('common.save')}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>Choose your theme.</CardDescription>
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
              <CardTitle>Language</CardTitle>
              <CardDescription>Choose your language.</CardDescription>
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
        </div>
      </div>
    </div>
  );
}

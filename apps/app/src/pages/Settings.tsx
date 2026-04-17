import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useT, useTranslation, LOCALES, type Locale } from '@/i18n';
import { useTheme } from '@/components/theme-provider';

export default function Settings() {
  const t = useT();
  const { locale, setLocale } = useTranslation();
  const { theme, setTheme } = useTheme();

  return (
    <div className="h-full overflow-y-auto">
      <div className="container mx-auto max-w-3xl px-6 py-8">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{t('nav.settings')}</h1>

        <div className="space-y-6">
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

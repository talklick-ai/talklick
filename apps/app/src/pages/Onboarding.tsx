import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

export default function Onboarding() {
  const t = useT();

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md space-y-8 text-center">
        <div>
          <h1 className="mb-2 text-3xl font-bold">{t('onboarding.welcome')}</h1>
          <p className="text-muted-foreground">
            Let's create your first agent so you can start using Talklick.
          </p>
        </div>

        <ol className="space-y-3 text-left">
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">
              1
            </span>
            <span>{t('onboarding.step1')}</span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground">
              2
            </span>
            <span className="text-muted-foreground">{t('onboarding.step2')}</span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground">
              3
            </span>
            <span className="text-muted-foreground">{t('onboarding.step3')}</span>
          </li>
        </ol>

        <Button asChild size="lg" className="w-full">
          <Link to="/agents/new">{t('common.next')}</Link>
        </Button>
      </div>
    </main>
  );
}

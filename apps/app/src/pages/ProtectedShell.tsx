import { Navigate, Outlet } from 'react-router-dom';
import { AppShell } from '@/components/AppShell';
import { CommandPaletteProvider } from '@/components/CommandPalette';
import { useT } from '@/i18n';
import { useSession } from '@/lib/auth';

/**
 * Wraps all authenticated app routes. While the session probe is in flight
 * we render a minimal loading frame; unauthenticated users are bounced to
 * sign-in. The command palette provider lives here so ⌘K works everywhere
 * inside the authenticated app.
 */
export default function ProtectedShell() {
  const t = useT();
  const { data, isPending } = useSession();

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        {t('common.loading')}
      </div>
    );
  }

  if (!data?.session) {
    return <Navigate to="/auth/sign-in" replace />;
  }

  return (
    <CommandPaletteProvider>
      <AppShell>
        <Outlet />
      </AppShell>
    </CommandPaletteProvider>
  );
}

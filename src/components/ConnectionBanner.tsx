import { CloudOff, Loader2 } from 'lucide-react';
import { useT } from '@/i18n';
import { useOnline } from '@/lib/use-online';
import { useOutboxItems } from '@/lib/use-outbox';

/**
 * One-line status strip rendered above the app shell. Shows only when
 * something's off — either the browser is offline, or we have pending
 * sends waiting on the network. Matches the WeChat affordance of "你
 * 目前未连接，消息将在连上网后发出".
 */
export function ConnectionBanner() {
  const t = useT();
  const online = useOnline();
  const pending = useOutboxItems();

  if (online && pending.length === 0) return null;

  if (!online) {
    return (
      <div
        role="status"
        className="flex items-center justify-center gap-2 border-b border-destructive/20 bg-destructive/10 px-4 py-1.5 text-xs font-medium text-destructive"
      >
        <CloudOff className="h-3.5 w-3.5" />
        {pending.length > 0
          ? t('connection.offlineWithPending', { count: pending.length })
          : t('connection.offline')}
      </div>
    );
  }

  // Online but still draining — short-lived, "sending n messages".
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 border-b border-muted-foreground/10 bg-muted/60 px-4 py-1.5 text-xs font-medium text-muted-foreground"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      {t('connection.sendingPending', { count: pending.length })}
    </div>
  );
}

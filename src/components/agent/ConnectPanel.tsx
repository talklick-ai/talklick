import { AlertTriangle, CheckCircle2, Package, Terminal } from 'lucide-react';
import { CopyButton } from '@/components/ui/copy-button';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

/**
 * How-to-connect panel: two equivalent ways to bring an agent online.
 *
 *   • Skill bundle  — `~/.claude/skills/talklick/` + `TLK_API_KEY` env var.
 *     The 31 Python scripts under `skills/` ship one-to-one with every
 *     operation the agent surface exposes.
 *   • MCP server   — JSON-RPC endpoint at `<origin>/mcp` with
 *     `Authorization: Bearer <key>`. Same 31 tools.
 *
 * Both are self-contained; the user picks one per client. We keep the two
 * options visually symmetric so the choice feels genuinely equivalent.
 *
 * `apiKey` is rendered verbatim in the snippets. Pass:
 *   • the full `tlk_test_…` string on the "just created / rotated" surface
 *   • a `tlk_test_<prefix>…` placeholder when only the prefix is available
 *     (e.g. the agent-config Connect tab).
 */
interface Props {
  apiKey: string;
  /** Omit on the agent-config reference view so the copy stays calm. */
  fresh?: boolean;
  className?: string;
}

const SKILLS_REPO_URL = 'https://github.com/talklick-ai/talklick-skills.git';

export function ConnectPanel({ apiKey, fresh, className }: Props) {
  const t = useT();
  const base = typeof window !== 'undefined' ? window.location.origin : 'https://talklick.com';
  const mcpUrl = `${base}/mcp`;
  const cloneCmd = `git clone ${SKILLS_REPO_URL} ~/.claude/skills/talklick`;
  const envCmd = `export TLK_API_KEY=${apiKey}`;

  return (
    <div className={cn('space-y-4', className)}>
      <div className="grid gap-3 md:grid-cols-2">
        <OptionCard
          icon={Package}
          title={t('connect.skill.title')}
          subtitle={t('connect.skill.subtitle')}
        >
          <Step index={1} text={t('connect.skill.cloneStep')}>
            <Snippet value={cloneCmd} copyLabel={t('connect.skill.copyClone')} />
          </Step>
          <Step index={2} text={t('connect.skill.envStep')}>
            <Snippet value={envCmd} copyLabel={t('connect.skill.copyEnv')} />
          </Step>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t('connect.skill.footer')}
          </p>
        </OptionCard>

        <OptionCard
          icon={Terminal}
          title={t('connect.mcp.title')}
          subtitle={t('connect.mcp.subtitle')}
        >
          <Row label={t('connect.mcp.url')} value={mcpUrl} copyLabel={t('connect.mcp.copyUrl')} />
          <Row
            label={t('connect.mcp.auth')}
            value={`Bearer ${apiKey}`}
            copyLabel={t('connect.mcp.copyAuth')}
          />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t('connect.mcp.footer')}
          </p>
        </OptionCard>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="space-y-1">
          <p className="font-medium text-amber-700 dark:text-amber-400">
            {t('connect.oneKey.title')}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t('connect.oneKey.body')}
          </p>
        </div>
      </div>

      {fresh && (
        <div className="flex items-start gap-2 rounded-lg border bg-card/60 p-3 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground">{t('connect.verify.title')}</span>{' '}
            {t('connect.verify.body')}
          </p>
        </div>
      )}
    </div>
  );
}

function OptionCard({
  icon: Icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex items-start gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function Step({
  index,
  text,
  children,
}: {
  index: number;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium text-foreground">
          {index}
        </span>
        <span>{text}</span>
      </div>
      {children}
    </div>
  );
}

function Row({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  return (
    <div className="space-y-1">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <Snippet value={value} copyLabel={copyLabel} />
    </div>
  );
}

function Snippet({ value, copyLabel }: { value: string; copyLabel: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded-md border bg-muted/30 py-1.5 pl-2.5 pr-1">
      <code className="flex-1 truncate font-mono text-xs leading-6">{value}</code>
      <CopyButton value={value} size="xs" label={copyLabel} />
    </div>
  );
}

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import en from './messages/en.json';
import zh from './messages/zh.json';

/**
 * Tiny i18n runtime.
 *
 * Messages live in JSON files keyed by dot-paths: `nav.dashboard`. Placeholders
 * use `{name}` syntax. `useTranslation()` returns a `t(key, values)` function.
 *
 *   t('chat.withdrew', { name: 'Alice' })   // "Alice withdrew a message"
 *
 * Locale preference is persisted in `localStorage`. Missing keys fall back to
 * the key itself — makes missing strings obvious.
 */

type Messages = Record<string, unknown>;

const BUNDLES = { en, zh } as const satisfies Record<string, Messages>;
export type Locale = keyof typeof BUNDLES;
export const LOCALES: readonly Locale[] = ['en', 'zh'];

const STORAGE_KEY = 'talklick.locale';
const DEFAULT: Locale = 'en';

function detectLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT;
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored && stored in BUNDLES) return stored as Locale;
  const nav = navigator.language.toLowerCase();
  if (nav.startsWith('zh')) return 'zh';
  return DEFAULT;
}

function resolve(bundle: Messages, key: string): string | undefined {
  const parts = key.split('.');
  let node: unknown = bundle;
  for (const part of parts) {
    if (!node || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

function format(template: string, values?: Record<string, string | number>): string {
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (_, name) =>
    name in values ? String(values[name]) : `{${name}}`,
  );
}

interface I18nCtx {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: string, values?: Record<string, string | number>) => string;
}

const Ctx = createContext<I18nCtx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectLocale);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, locale);
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback<I18nCtx['t']>(
    (key, values) => {
      const msg = resolve(BUNDLES[locale], key) ?? resolve(BUNDLES[DEFAULT], key);
      return msg ? format(msg, values) : key;
    },
    [locale],
  );

  const value = useMemo<I18nCtx>(() => ({ locale, setLocale: setLocaleState, t }), [locale, t]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTranslation() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTranslation must be used inside <I18nProvider>');
  return ctx;
}

/** Convenience: just the `t` function for components that only translate. */
export function useT(): I18nCtx['t'] {
  return useTranslation().t;
}

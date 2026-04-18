import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'talklick.theme';

interface ThemeCtx {
  theme: Theme;
  setTheme: (t: Theme) => void;
  /** Resolved theme ('light' | 'dark' after system→concrete resolution). */
  resolved: 'light' | 'dark';
}

const Ctx = createContext<ThemeCtx | null>(null);

function readStored(): Theme {
  if (typeof window === 'undefined') return 'system';
  const s = localStorage.getItem(STORAGE_KEY);
  return s === 'light' || s === 'dark' || s === 'system' ? s : 'system';
}

function resolveSystem(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readStored);
  const [resolved, setResolved] = useState<'light' | 'dark'>(() =>
    theme === 'system' ? resolveSystem() : theme,
  );

  useEffect(() => {
    const apply = (t: Theme) => {
      const concrete = t === 'system' ? resolveSystem() : t;
      setResolved(concrete);
      document.documentElement.classList.toggle('dark', concrete === 'dark');
    };
    apply(theme);

    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => apply('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);

  const setTheme = (t: Theme) => {
    localStorage.setItem(STORAGE_KEY, t);
    setThemeState(t);
  };

  return <Ctx.Provider value={{ theme, setTheme, resolved }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

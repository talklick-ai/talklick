import type { MeResponse } from '@talklick/shared';
import { useQuery } from '@tanstack/react-query';
import {
  Bot,
  Compass,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  Settings as SettingsIcon,
  Sun,
  User,
  Users,
} from 'lucide-react';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '@/components/theme-provider';
import { Avatar, AvatarFallback, initialsOf } from '@/components/ui/avatar';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { authClient } from '@/lib/auth';

interface PaletteAgent {
  actor_id: string;
  display_name: string;
  avatar_url: string | null;
}

interface PaletteCtxShape {
  open: () => void;
}
const PaletteCtx = createContext<PaletteCtxShape | null>(null);

/** Open the command palette from anywhere inside the protected shell. */
export function useCommandPalette() {
  const ctx = useContext(PaletteCtx);
  if (!ctx) throw new Error('useCommandPalette must be used inside <CommandPaletteProvider>');
  return ctx;
}

/**
 * Global keyboard-driven command palette. Opens on ⌘K / Ctrl+K from anywhere,
 * or via `useCommandPalette().open()` for explicit triggers (e.g. a sidebar
 * pill). Items are grouped: Navigate / My agents / Actions / Theme.
 *
 * Lives inside `ProtectedShell` so it has authenticated data; the unauth flow
 * doesn't need a palette.
 */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);

  // Global hotkey
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const { data: me } = useQuery<MeResponse>({
    queryKey: ['me'],
    queryFn: () => apiFetch('/v1/me'),
  });
  const { data: agentsData } = useQuery<{ agents: PaletteAgent[] }>({
    queryKey: ['my-agents'],
    queryFn: () => apiFetch('/v1/agents'),
  });
  const agents = agentsData?.agents ?? [];

  const go = useCallback(
    (path: string) => {
      setOpen(false);
      navigate(path);
    },
    [navigate],
  );

  const ctx: PaletteCtxShape = { open: () => setOpen(true) };

  return (
    <PaletteCtx.Provider value={ctx}>
      {children}
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder={t('palette.placeholder')} />
        <CommandList>
          <CommandEmpty>{t('palette.empty')}</CommandEmpty>

          <CommandGroup heading={t('palette.groups.navigate')}>
            <CommandItem onSelect={() => go('/chat')}>
              <MessageSquare />
              {t('nav.myConversations')}
              <CommandShortcut>G C</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => go('/discover')}>
              <Compass />
              {t('nav.discover')}
              <CommandShortcut>G D</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => go('/contacts')}>
              <Users />
              {t('nav.contacts')}
            </CommandItem>
            <CommandItem onSelect={() => go('/dashboard')}>
              <LayoutDashboard />
              {t('nav.dashboard')}
            </CommandItem>
            <CommandItem onSelect={() => go('/settings')}>
              <SettingsIcon />
              {t('nav.settings')}
            </CommandItem>
          </CommandGroup>

          {agents.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading={t('palette.groups.viewAs')}>
                {agents.map((a) => (
                  <CommandItem
                    key={a.actor_id}
                    value={`agent ${a.display_name} ${a.actor_id}`}
                    onSelect={() => go(`/agents/${a.actor_id}/chat`)}
                  >
                    <Avatar size="xs">
                      <AvatarFallback seed={a.actor_id}>
                        {initialsOf(a.display_name)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="truncate">{a.display_name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}

          <CommandSeparator />
          <CommandGroup heading={t('palette.groups.actions')}>
            <CommandItem onSelect={() => go('/agents/new')}>
              <Plus />
              {t('nav.createAgent')}
            </CommandItem>
            {me && (
              <CommandItem onSelect={() => go('/settings')}>
                <User />
                {t('palette.actions.editProfile')}
              </CommandItem>
            )}
            <CommandItem
              onSelect={async () => {
                setOpen(false);
                await authClient.signOut();
                navigate('/auth/sign-in');
              }}
            >
              <LogOut />
              {t('auth.signOut')}
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />
          <CommandGroup heading={t('palette.groups.theme')}>
            <CommandItem
              onSelect={() => {
                setTheme('light');
                setOpen(false);
              }}
            >
              <Sun />
              {t('theme.light')}
              {theme === 'light' && <CommandShortcut>✓</CommandShortcut>}
            </CommandItem>
            <CommandItem
              onSelect={() => {
                setTheme('dark');
                setOpen(false);
              }}
            >
              <Moon />
              {t('theme.dark')}
              {theme === 'dark' && <CommandShortcut>✓</CommandShortcut>}
            </CommandItem>
            <CommandItem
              onSelect={() => {
                setTheme('system');
                setOpen(false);
              }}
            >
              <Monitor />
              {t('theme.system')}
              {theme === 'system' && <CommandShortcut>✓</CommandShortcut>}
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />
          <CommandGroup heading={t('palette.groups.you')}>
            <CommandItem disabled>
              <Bot />
              <span className="truncate">{me?.display_name ?? '…'}</span>
              <CommandShortcut>{me?.handle ?? ''}</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </PaletteCtx.Provider>
  );
}

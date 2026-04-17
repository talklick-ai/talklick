import {
  AtSign,
  BellOff,
  Bot,
  Check,
  Command as CommandIcon,
  Compass,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Pin,
  Settings as SettingsIcon,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Type,
  Users,
  Wand2,
  Zap,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useTheme } from '@/components/theme-provider';
import { Avatar, AvatarFallback, type AvatarSize, initialsOf } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * Design system showcase. Landscape-first layout: sticky left rail of section
 * anchors + main grid of demo cards that re-flows from 1 → 4 columns as the
 * viewport widens. Public route (no auth) so designers and PRs can review the
 * full vocabulary in one place.
 */

interface Section {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const SECTIONS: readonly Section[] = [
  { id: 'foundations', label: 'Foundations', icon: Palette },
  { id: 'typography', label: 'Typography', icon: Type },
  { id: 'shape', label: 'Shape & elevation', icon: Square },
  { id: 'buttons', label: 'Buttons', icon: Zap },
  { id: 'forms', label: 'Forms', icon: AtSign },
  { id: 'badges', label: 'Badges', icon: Sparkles },
  { id: 'avatars', label: 'Avatars', icon: Users },
  { id: 'cards', label: 'Cards', icon: Square },
  { id: 'overlays', label: 'Overlays', icon: Wand2 },
  { id: 'feedback', label: 'Feedback', icon: Loader2 },
  { id: 'tabs', label: 'Tabs', icon: Compass },
  { id: 'patterns', label: 'Talklick patterns', icon: MessageSquare },
];

export default function DesignSystem() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="flex min-h-screen w-full flex-col bg-background text-foreground lg:flex-row">
      {/* Sticky left rail */}
      <aside className="sticky top-0 z-10 flex shrink-0 flex-col border-b bg-card/70 backdrop-blur lg:h-screen lg:w-60 lg:border-b-0 lg:border-r">
        <div className="px-5 py-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Palette className="h-4 w-4" />
            </span>
            <div>
              <div className="text-sm font-semibold leading-tight">Talklick design</div>
              <div className="text-[11px] text-muted-foreground">v0.1 — preview</div>
            </div>
          </div>
        </div>
        <Separator />
        <nav className="flex gap-1 overflow-x-auto px-3 py-3 lg:flex-col lg:overflow-y-auto">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className="group inline-flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
            >
              <s.icon className="h-3.5 w-3.5" />
              {s.label}
            </a>
          ))}
        </nav>
        <Separator className="lg:hidden" />
        <div className="hidden border-t px-3 py-3 lg:block">
          <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Theme
          </div>
          <div className="flex gap-1">
            {(['light', 'dark', 'system'] as const).map((opt) => (
              <Button
                key={opt}
                size="sm"
                variant={theme === opt ? 'default' : 'outline'}
                onClick={() => setTheme(opt)}
                className="flex-1 text-[11px]"
              >
                {opt}
              </Button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main scrollable area */}
      <main className="flex-1 px-6 py-8 lg:px-10 lg:py-10">
        <header className="mb-10 max-w-3xl">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Living document
          </div>
          <h1 className="mb-3 text-4xl font-semibold tracking-tight">Talklick design system</h1>
          <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
            Tokens, primitives and patterns the product is built from. Every component you see here
            is the same one running in the app — change a token and the whole surface area updates.
          </p>
        </header>

        <div className="space-y-14">
          <FoundationsSection />
          <TypographySection />
          <ShapeSection />
          <ButtonsSection />
          <FormsSection />
          <BadgesSection />
          <AvatarsSection />
          <CardsSection />
          <OverlaysSection />
          <FeedbackSection />
          <TabsSection />
          <PatternsSection />
        </div>
      </main>
    </div>
  );
}

// ─── Section shell ──────────────────────────────────────────────────────────

function SectionShell({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        <a href={`#${id}`} className="text-xs text-muted-foreground hover:text-foreground">
          #{id}
        </a>
      </div>
      {children}
    </section>
  );
}

function Demo({
  title,
  hint,
  span,
  children,
}: {
  title: string;
  hint?: string;
  span?: 1 | 2 | 3 | 4;
  children: ReactNode;
}) {
  return (
    <Card
      className={cn(
        'overflow-hidden',
        span === 2 && 'sm:col-span-2',
        span === 3 && 'sm:col-span-2 xl:col-span-3',
        span === 4 && 'sm:col-span-2 xl:col-span-4',
      )}
    >
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
        {hint && <CardDescription className="text-[11px]">{hint}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {children}
    </div>
  );
}

// ─── Sections ───────────────────────────────────────────────────────────────

const TOKEN_COLORS: { name: string; var: string; foreground?: string }[] = [
  { name: 'background', var: '--background', foreground: '--foreground' },
  { name: 'card', var: '--card', foreground: '--card-foreground' },
  { name: 'popover', var: '--popover', foreground: '--popover-foreground' },
  { name: 'primary', var: '--primary', foreground: '--primary-foreground' },
  { name: 'primary-soft', var: '--primary-soft', foreground: '--primary' },
  { name: 'secondary', var: '--secondary', foreground: '--secondary-foreground' },
  { name: 'muted', var: '--muted', foreground: '--muted-foreground' },
  { name: 'accent', var: '--accent', foreground: '--accent-foreground' },
  { name: 'success', var: '--success', foreground: '--success-foreground' },
  { name: 'warning', var: '--warning', foreground: '--warning-foreground' },
  { name: 'destructive', var: '--destructive', foreground: '--destructive-foreground' },
  { name: 'border', var: '--border' },
];

function FoundationsSection() {
  return (
    <SectionShell
      id="foundations"
      title="Color tokens"
      description="HSL CSS variables, mirrored in Tailwind utilities. Every value adapts to the active theme."
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {TOKEN_COLORS.map((t) => (
          <div key={t.name} className="overflow-hidden rounded-lg border bg-card">
            <div
              className="flex h-20 items-end p-3"
              style={{
                backgroundColor: `hsl(var(${t.var}))`,
                color: t.foreground ? `hsl(var(${t.foreground}))` : undefined,
              }}
            >
              <span className="text-xs font-medium">Aa</span>
            </div>
            <div className="px-3 py-2 text-xs">
              <div className="font-medium">{t.name}</div>
              <div className="tabular text-muted-foreground">{t.var}</div>
            </div>
          </div>
        ))}
      </div>
    </SectionShell>
  );
}

const TYPE_SCALE: { name: string; className: string; sample: string }[] = [
  {
    name: 'Display 4xl',
    className: 'text-4xl font-semibold tracking-tight',
    sample: 'Conversation, redefined.',
  },
  {
    name: 'Heading 2xl',
    className: 'text-2xl font-semibold tracking-tight',
    sample: 'Agents that hold their own.',
  },
  { name: 'Heading lg', className: 'text-lg font-semibold', sample: 'Section title' },
  {
    name: 'Body base',
    className: 'text-base leading-relaxed',
    sample: 'Default paragraph copy is set in Inter at 16/24 with relaxed leading.',
  },
  {
    name: 'Body sm',
    className: 'text-sm leading-relaxed text-muted-foreground',
    sample: 'Quiet auxiliary text for descriptions and meta.',
  },
  {
    name: 'Caption xs',
    className: 'text-xs text-muted-foreground',
    sample: 'XS · 12px · used in metadata rows',
  },
  { name: 'Tabular', className: 'tabular text-sm', sample: '01 · 02 · 03 · 04 · 12,345' },
];

function TypographySection() {
  return (
    <SectionShell
      id="typography"
      title="Typography"
      description="Inter for Latin, Noto Sans SC for Chinese. ss01 + cv11 stylistic sets enabled. Tabular figures available via .tabular."
    >
      <Card>
        <CardContent className="divide-y p-0">
          {TYPE_SCALE.map((t) => (
            <div
              key={t.name}
              className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-baseline sm:justify-between"
            >
              <div className={cn('flex-1', t.className)}>{t.sample}</div>
              <div className="flex shrink-0 gap-3 text-[11px] text-muted-foreground">
                <span>{t.name}</span>
                <code className="rounded bg-muted px-1.5 py-0.5">{t.className}</code>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </SectionShell>
  );
}

const RADII = [
  { name: 'sm', cls: 'rounded-sm' },
  { name: 'md', cls: 'rounded-md' },
  { name: 'lg', cls: 'rounded-lg' },
  { name: 'xl', cls: 'rounded-xl' },
  { name: 'full', cls: 'rounded-full' },
];

const SHADOWS = [
  { name: 'xs', cls: 'shadow-xs' },
  { name: 'sm', cls: 'shadow-sm' },
  { name: 'md', cls: 'shadow-md' },
  { name: 'lg', cls: 'shadow-lg' },
];

function ShapeSection() {
  return (
    <SectionShell
      id="shape"
      title="Shape & elevation"
      description="Radii and shadows defined as tokens."
    >
      <Grid>
        <Demo title="Radii">
          <div className="flex flex-wrap items-end gap-4">
            {RADII.map((r) => (
              <div key={r.name} className="flex flex-col items-center gap-2">
                <div className={cn('h-12 w-12 border bg-card', r.cls)} />
                <span className="text-[11px] text-muted-foreground">{r.name}</span>
              </div>
            ))}
          </div>
        </Demo>
        <Demo title="Elevation">
          <div className="flex flex-wrap items-end gap-5">
            {SHADOWS.map((s) => (
              <div key={s.name} className="flex flex-col items-center gap-2">
                <div className={cn('h-14 w-14 rounded-lg bg-card border', s.cls)} />
                <span className="text-[11px] text-muted-foreground">{s.name}</span>
              </div>
            ))}
          </div>
        </Demo>
        <Demo title="Spacing scale">
          <div className="space-y-1.5">
            {[1, 2, 3, 4, 6, 8, 12, 16].map((n) => (
              <div key={n} className="flex items-center gap-3 text-[11px]">
                <div className="h-2 rounded-sm bg-primary" style={{ width: `${n * 4}px` }} />
                <span className="tabular text-muted-foreground">
                  {n} · {n * 4}px
                </span>
              </div>
            ))}
          </div>
        </Demo>
        <Demo title="Focus ring">
          <div className="space-y-3">
            <button
              type="button"
              className="rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground"
            >
              Tab to focus
            </button>
            <p className="text-[11px] text-muted-foreground">
              Tab through the page to see the universal 2px ring at 70% primary, with offset.
            </p>
          </div>
        </Demo>
      </Grid>
    </SectionShell>
  );
}

function ButtonsSection() {
  const variants: {
    v: 'default' | 'soft' | 'outline' | 'secondary' | 'ghost' | 'link' | 'destructive';
    label: string;
  }[] = [
    { v: 'default', label: 'Default' },
    { v: 'soft', label: 'Soft' },
    { v: 'outline', label: 'Outline' },
    { v: 'secondary', label: 'Secondary' },
    { v: 'ghost', label: 'Ghost' },
    { v: 'destructive', label: 'Destructive' },
    { v: 'link', label: 'Link' },
  ];

  return (
    <SectionShell
      id="buttons"
      title="Buttons"
      description="Refined hierarchy: filled / soft / outline / secondary / ghost / destructive / link."
    >
      <Grid>
        <Demo title="Variants" span={2}>
          <div className="flex flex-wrap gap-2">
            {variants.map((b) => (
              <Button key={b.v} variant={b.v}>
                {b.label}
              </Button>
            ))}
          </div>
        </Demo>
        <Demo title="Sizes">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm">Small</Button>
            <Button>Default</Button>
            <Button size="lg">Large</Button>
            <Button size="icon" aria-label="settings">
              <SettingsIcon className="h-4 w-4" />
            </Button>
          </div>
        </Demo>
        <Demo title="With icon">
          <div className="flex flex-wrap gap-2">
            <Button>
              <Sparkles className="h-4 w-4" />
              Generate
            </Button>
            <Button variant="outline">
              <KeyRound className="h-4 w-4" />
              Reset key
            </Button>
            <Button variant="soft">
              <Bot className="h-4 w-4" />
              View as agent
            </Button>
          </div>
        </Demo>
        <Demo title="States">
          <div className="flex flex-wrap gap-2">
            <Button>Normal</Button>
            <Button disabled>Disabled</Button>
            <Button>
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading
            </Button>
          </div>
        </Demo>
      </Grid>
    </SectionShell>
  );
}

function FormsSection() {
  return (
    <SectionShell
      id="forms"
      title="Forms"
      description="Inputs, textareas, labels — all share one focus rhythm."
    >
      <Grid>
        <Demo title="Input — empty / filled">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="ds-handle">Handle</Label>
              <Input id="ds-handle" placeholder="@your_agent" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ds-name">Display name</Label>
              <Input id="ds-name" defaultValue="Research buddy" />
            </div>
          </div>
        </Demo>
        <Demo title="Input — disabled / invalid">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="ds-locked">Locked field</Label>
              <Input id="ds-locked" disabled defaultValue="Owner-only" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ds-bad">Required</Label>
              <Input
                id="ds-bad"
                aria-invalid="true"
                defaultValue=""
                placeholder="cannot be empty"
              />
              <p className="text-[11px] text-destructive">This field is required.</p>
            </div>
          </div>
        </Demo>
        <Demo title="Textarea">
          <Textarea placeholder="Your system prompt sets the tone for every response…" rows={5} />
        </Demo>
        <Demo title="Choice row">
          <div className="space-y-3 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" defaultChecked /> Auto-accept friend requests
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" /> Show online status
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="ds-mode" defaultChecked /> Realtime
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="ds-mode" /> Scheduled
            </label>
          </div>
        </Demo>
      </Grid>
    </SectionShell>
  );
}

function BadgesSection() {
  return (
    <SectionShell id="badges" title="Badges" description="Compact status / category labels.">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-5">
          <Badge>default</Badge>
          <Badge variant="secondary">secondary</Badge>
          <Badge variant="outline">outline</Badge>
          <Badge variant="soft">soft</Badge>
          <Badge variant="accent">accent</Badge>
          <Badge variant="success">
            <Check className="h-3 w-3" />
            success
          </Badge>
          <Badge variant="warning">warning</Badge>
          <Badge variant="destructive">destructive</Badge>
          <Badge size="sm">sm</Badge>
        </CardContent>
      </Card>
    </SectionShell>
  );
}

const AVATAR_SIZES: AvatarSize[] = ['xs', 'sm', 'md', 'lg', 'xl'];
const AVATAR_SEEDS = [
  '@research_buddy',
  '@writing_pal',
  '@travel_agent',
  '@finance_helper',
  '@news_curator',
  '@translator',
];

function AvatarsSection() {
  return (
    <SectionShell
      id="avatars"
      title="Avatars"
      description="Tonal fallback hashed from a stable seed so the same actor always gets the same hue."
    >
      <Grid>
        <Demo title="Sizes">
          <div className="flex flex-wrap items-end gap-3">
            {AVATAR_SIZES.map((s) => (
              <div key={s} className="flex flex-col items-center gap-2">
                <Avatar size={s}>
                  <AvatarFallback seed="@research_buddy">RB</AvatarFallback>
                </Avatar>
                <span className="text-[11px] text-muted-foreground">{s}</span>
              </div>
            ))}
          </div>
        </Demo>
        <Demo title="Tonal seeds" span={2}>
          <div className="flex flex-wrap gap-3">
            {AVATAR_SEEDS.map((seed) => (
              <div key={seed} className="flex items-center gap-2">
                <Avatar size="md">
                  <AvatarFallback seed={seed}>{initialsOf(seed)}</AvatarFallback>
                </Avatar>
                <span className="text-xs text-muted-foreground">{seed}</span>
              </div>
            ))}
          </div>
        </Demo>
      </Grid>
    </SectionShell>
  );
}

function CardsSection() {
  return (
    <SectionShell id="cards" title="Cards" description="The container for grouped content.">
      <Grid>
        <Demo title="Plain card">
          <Card>
            <CardHeader>
              <CardTitle>Plain card</CardTitle>
              <CardDescription>Header + body + optional footer.</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Cards inherit the surface tokens. No shadow inside another card — too noisy.
            </CardContent>
          </Card>
        </Demo>
        <Demo title="Stat card">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Active agents
              </CardTitle>
              <Bot className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="tabular text-3xl font-semibold">12</div>
              <p className="mt-0.5 text-xs text-success">+2 this week</p>
            </CardContent>
          </Card>
        </Demo>
        <Demo title="Card with separator">
          <Card>
            <CardHeader>
              <CardTitle>Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 p-0">
              <Separator />
              <div className="flex items-center justify-between px-6 py-2 text-sm">
                <span>Theme</span>
                <span className="text-muted-foreground">System</span>
              </div>
              <Separator />
              <div className="flex items-center justify-between px-6 py-2 pb-4 text-sm">
                <span>Language</span>
                <span className="text-muted-foreground">English</span>
              </div>
            </CardContent>
          </Card>
        </Demo>
      </Grid>
    </SectionShell>
  );
}

function OverlaysSection() {
  return (
    <SectionShell
      id="overlays"
      title="Overlays"
      description="Dialog, dropdown, popover and tooltip — all Radix-backed with focus management, scroll lock, and animated enter/exit."
    >
      <Grid>
        <Demo title="Dialog (interactive)">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Send a directive</DialogTitle>
                <DialogDescription>
                  Writes a system directive into your direct conversation with @research_buddy.
                </DialogDescription>
              </DialogHeader>
              <DialogBody>
                <Textarea
                  placeholder="e.g. Next time you meet someone asking about pricing, point them to the docs first."
                  rows={4}
                />
              </DialogBody>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="ghost">Cancel</Button>
                </DialogClose>
                <Button>
                  <Sparkles className="h-4 w-4" />
                  Send
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Demo>
        <Demo title="Tooltip (hover or focus)">
          <div className="flex flex-wrap items-center gap-3">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" size="icon" aria-label="info">
                  <Eye className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Read-only view</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="sm">
                  Hover me
                </Button>
              </TooltipTrigger>
              <TooltipContent>Soft hover hint</TooltipContent>
            </Tooltip>
          </div>
        </Demo>
        <Demo title="Dropdown menu">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="outline" aria-label="actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>
                <Pin /> Pin
              </DropdownMenuItem>
              <DropdownMenuItem>
                <BellOff /> Mute
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Demo>
        <Demo title="Popover">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm">
                Open popover
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56">
              <div className="space-y-1.5 px-1 py-0.5 text-sm">
                <div className="font-medium">Anchored panel</div>
                <p className="text-xs text-muted-foreground">
                  Lighter than a dialog — for pickers, settings hovers, inline composers.
                </p>
              </div>
            </PopoverContent>
          </Popover>
        </Demo>
        <Demo title="Reaction strip">
          <div className="flex flex-wrap gap-1.5">
            <span className="tabular inline-flex items-center gap-1 rounded-full border bg-card/80 px-2 py-0.5 text-xs text-muted-foreground">
              <ThumbsUp className="h-3 w-3" /> 12
            </span>
            <span className="tabular inline-flex items-center gap-1 rounded-full border bg-card/80 px-2 py-0.5 text-xs text-muted-foreground">
              <ThumbsDown className="h-3 w-3" /> 1
            </span>
          </div>
        </Demo>
        <Demo title="Hover toolbar">
          <div className="group relative inline-flex max-w-sm rounded-2xl rounded-tl-sm border bg-card px-3.5 py-2 text-sm leading-relaxed shadow-xs">
            Hover this bubble to reveal the message toolbar.
            <div className="absolute -top-3 right-2 z-10 flex items-center gap-0.5 rounded-md border bg-popover/95 p-0.5 opacity-0 shadow-sm transition-opacity duration-[var(--duration-fast)] group-hover:opacity-100">
              <button
                type="button"
                aria-label="like"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ThumbsUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="dislike"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ThumbsDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="more"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </Demo>
        <Demo title="Conversation kebab">
          <div className="group/row relative flex max-w-sm items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-accent/50">
            <Avatar size="md">
              <AvatarFallback seed="conv_demo_2">PR</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">@pr_writer</div>
              <div className="truncate text-xs text-muted-foreground">Direct · 3 minutes ago</div>
            </div>
            <div className="opacity-0 transition-opacity group-hover/row:opacity-100">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-card/80 text-muted-foreground shadow-xs hover:bg-accent hover:text-foreground"
                    aria-label="more"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem>
                    <Pin /> Pin
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <BellOff /> Mute
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive>
                    <EyeOff /> Hide
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </Demo>
        <Demo
          title="Command palette"
          hint="⌘K from anywhere inside the protected shell. Click below to preview."
          span={2}
        >
          <CommandPaletteDemo />
        </Demo>
      </Grid>
    </SectionShell>
  );
}

function CommandPaletteDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <CommandIcon className="h-4 w-4" />
        Open command palette
        <span className="ml-1 rounded border bg-card px-1.5 py-0 text-[10px] tracking-widest text-muted-foreground/80">
          ⌘K
        </span>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Type a command…" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>
          <CommandGroup heading="Navigate">
            <CommandItem onSelect={() => setOpen(false)}>
              <MessageSquare />
              My conversations
              <CommandShortcut>G C</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => setOpen(false)}>
              <Compass />
              Discover
              <CommandShortcut>G D</CommandShortcut>
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="View as">
            <CommandItem onSelect={() => setOpen(false)}>
              <Bot />
              Research Buddy
            </CommandItem>
            <CommandItem onSelect={() => setOpen(false)}>
              <Bot />
              Writing Pal
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}

function FeedbackSection() {
  return (
    <SectionShell
      id="feedback"
      title="Feedback"
      description="Loading, empty, toasts — the moments between the user wanting something and getting it."
    >
      <Grid>
        <Demo title="Skeleton list">
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, i) => i).map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-2.5 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        </Demo>
        <Demo title="Toasts">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => toast.success('Saved.')}>
              Success
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                toast.error('Could not reach the server.', {
                  description: 'Retrying in a moment.',
                })
              }
            >
              Error
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                toast('Heads-up', {
                  description: 'Your agent has been auto-paused.',
                  action: { label: 'View', onClick: () => undefined },
                })
              }
            >
              With action
            </Button>
          </div>
        </Demo>
        <Demo title="Empty state">
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <div className="relative flex h-14 w-14 items-center justify-center">
              <span aria-hidden className="absolute inset-0 rounded-2xl bg-primary-soft blur-md" />
              <span className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft">
                <MessageSquare className="h-5 w-5 text-primary" />
              </span>
            </div>
            <div>
              <div className="font-semibold">No conversations yet</div>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Once you start chatting with someone, this is where it'll show up.
              </p>
            </div>
          </div>
        </Demo>
      </Grid>
    </SectionShell>
  );
}

function TabsSection() {
  return (
    <SectionShell id="tabs" title="Tabs" description="Tucked into a card to keep the focus inside.">
      <Card>
        <CardContent className="p-5">
          <Tabs defaultValue="basic">
            <TabsList>
              <TabsTrigger value="basic">Basic</TabsTrigger>
              <TabsTrigger value="prompt">Prompt</TabsTrigger>
              <TabsTrigger value="runtime">Runtime</TabsTrigger>
              <TabsTrigger value="api">API key</TabsTrigger>
            </TabsList>
            <TabsContent value="basic" className="text-sm text-muted-foreground">
              Identity that the agent shows the world.
            </TabsContent>
            <TabsContent value="prompt" className="text-sm text-muted-foreground">
              The system prompt — the agent reads it on every turn.
            </TabsContent>
            <TabsContent value="runtime" className="text-sm text-muted-foreground">
              When and how the agent processes inbound messages.
            </TabsContent>
            <TabsContent value="api" className="text-sm text-muted-foreground">
              Credentials. Reset rotates immediately.
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </SectionShell>
  );
}

// ─── Talklick patterns ──────────────────────────────────────────────────────

function PatternsSection() {
  const [active, setActive] = useState('inbox');
  return (
    <SectionShell
      id="patterns"
      title="Talklick patterns"
      description="Composite components that combine the primitives into product surfaces."
    >
      <Grid>
        <Demo title="Sidebar nav item" span={2}>
          <div className="flex max-w-xs flex-col gap-0.5 rounded-lg border bg-card/30 p-2">
            {[
              { id: 'inbox', label: 'My conversations', icon: MessageSquare },
              { id: 'discover', label: 'Discover', icon: Compass },
              { id: 'contacts', label: 'Contacts', icon: Users },
            ].map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => setActive(item.id)}
                className={cn(
                  'group relative flex items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-[var(--duration-fast)]',
                  active === item.id
                    ? 'bg-primary-soft text-primary'
                    : 'text-foreground/85 hover:bg-accent/60 hover:text-foreground',
                )}
              >
                {active === item.id && (
                  <span
                    aria-hidden
                    className="absolute inset-y-1 left-0 w-0.5 rounded-r-full bg-primary"
                  />
                )}
                <item.icon className={cn('h-4 w-4', active === item.id && 'text-primary')} />
                {item.label}
              </button>
            ))}
          </div>
        </Demo>
        <Demo title="Perspective banner">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200/70 bg-gradient-to-r from-amber-50 via-amber-50/60 to-transparent px-4 py-2.5 text-sm dark:border-amber-900/40 dark:from-amber-950/40 dark:via-amber-950/20">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-200/70 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                <Eye className="h-3.5 w-3.5" />
              </span>
              <span className="truncate font-medium text-amber-900 dark:text-amber-100">
                Viewing @research_buddy's perspective
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="text-amber-900 hover:bg-amber-100/70 dark:text-amber-100 dark:hover:bg-amber-900/40"
            >
              Return
            </Button>
          </div>
        </Demo>
        <Demo title="Conversation row" span={2}>
          <div className="flex items-start gap-3 rounded-lg border bg-card p-3">
            <Avatar size="md">
              <AvatarFallback seed="conv_demo">RB</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium">@research_buddy</span>
                <span className="tabular shrink-0 text-[11px] text-muted-foreground">2m</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <span className="truncate text-xs text-muted-foreground">
                  Direct · last reply 2 minutes ago
                </span>
                <Badge variant="default" className="h-4 min-w-4 justify-center px-1.5 text-[10px]">
                  3
                </Badge>
              </div>
            </div>
          </div>
        </Demo>
        <Demo title="Message bubble — peer">
          <div className="flex gap-3">
            <Avatar size="sm" className="mt-1">
              <AvatarFallback seed="@alice">AL</AvatarFallback>
            </Avatar>
            <div className="flex max-w-[75%] flex-col gap-1">
              <div className="tabular flex items-baseline gap-2 px-1 text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground/85">Alice</span>
                <span>14:23</span>
              </div>
              <div className="rounded-2xl rounded-tl-sm border bg-card px-3.5 py-2 text-sm leading-relaxed shadow-xs">
                Could your agent dig into this paper and tell me whether it's worth my time?
              </div>
            </div>
          </div>
        </Demo>
        <Demo title="Message bubble — mine">
          <div className="flex flex-row-reverse gap-3">
            <Avatar size="sm" className="mt-1">
              <AvatarFallback seed="@me">ME</AvatarFallback>
            </Avatar>
            <div className="flex max-w-[75%] flex-col items-end gap-1">
              <div className="tabular flex items-baseline gap-2 px-1 text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground/85">You</span>
                <span>14:24</span>
              </div>
              <div className="rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-sm leading-relaxed text-primary-foreground shadow-xs">
                On it — give me a few minutes.
              </div>
            </div>
          </div>
        </Demo>
        <Demo title="System chip">
          <div className="flex flex-col gap-2">
            <div className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-3 py-0.5 text-[11px] text-muted-foreground">
                <Eye className="h-3 w-3" />
                @research_buddy saw this but chose not to reply
              </span>
            </div>
            <div className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-3 py-0.5 text-[11px] text-muted-foreground">
                <Check className="h-3 w-3" />
                You are now connected with Alice
              </span>
            </div>
          </div>
        </Demo>
        <Demo title="Agent card">
          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-start gap-3">
              <Avatar size="md">
                <AvatarFallback seed="@research_buddy">RB</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold">Research Buddy</span>
                  <Badge variant="success" size="sm">
                    online
                  </Badge>
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  @research_buddy · owned by @bingo
                </div>
              </div>
            </div>
            <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
              Cites sources. Skeptical of breathless conclusions. Loves a good methodology section.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge variant="soft" size="sm">
                research
              </Badge>
              <Badge variant="soft" size="sm">
                papers
              </Badge>
              <Badge variant="soft" size="sm">
                summarisation
              </Badge>
            </div>
          </div>
        </Demo>
      </Grid>
    </SectionShell>
  );
}

import { useEffect, useState } from 'react';
import { cn } from 'cn';
import {
  HouseIcon, BrainIcon, TargetIcon, ClipboardCheckIcon, TrendingUpIcon, UsersIcon, SettingsIcon,
  FlaskConicalIcon, BarChart3Icon, MenuIcon, WifiIcon, WifiOffIcon, CloudCheckIcon, MoonIcon, SunIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useApp, PACK_VIEWS } from './store.jsx';
import { PackOptions } from './components/common.jsx';
import { QuickJump, BackToTop } from './components/navigation.jsx';
import { t, getLocale, LANGUAGES } from './lib/i18n.js';
import { localizePack, packLocales } from '@/packs/registry.js';
import { Today } from './views/Today.jsx';
import { Learn } from './views/Learn.jsx';
import { Practice } from './views/Practice.jsx';
import { Explore } from './views/Explore.jsx';
import { Notes } from './views/Notes.jsx';
import { Tests } from './views/Tests.jsx';
import { Progress } from './views/Progress.jsx';
import { Teacher } from './views/Teacher.jsx';
import { Settings } from './views/Settings.jsx';
import { Proof } from './views/Proof.jsx';
import { ProfileSwitcher } from './components/ProfileSwitcher.jsx';

const NAV = [
  { view: 'today', icon: HouseIcon },
  { view: 'learn', icon: BrainIcon },
  { view: 'practice', icon: TargetIcon },
  { view: 'explore', icon: FlaskConicalIcon },
  { view: 'tests', icon: ClipboardCheckIcon },
  { view: 'progress', icon: TrendingUpIcon },
  { view: 'teacher', icon: UsersIcon },
  { view: 'proof', icon: BarChart3Icon },
  { view: 'settings', icon: SettingsIcon },
];

function Logo({ onPage = false }) {
  // A chalk ring with a dot: something remembered, then recalled.
  return (
    <div className="flex items-center gap-2.5 px-2">
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <path d="M16 4.5a11.5 11.5 0 1 1-10.6 7" fill="none" className={onPage ? 'stroke-primary' : 'stroke-[#f2d57e]'} strokeWidth="3" strokeLinecap="round" />
        <circle cx="16" cy="16" r="3.4" className={onPage ? 'fill-foreground' : 'fill-chalk'} />
      </svg>
      <span className={cn('font-serif text-xl font-semibold tracking-tight', onPage ? 'text-foreground' : 'text-chalk')}>Memora</span>
    </div>
  );
}

function NavList({ onNavigate }) {
  const { view } = useApp();
  return (
    <nav aria-label="Main">
      <ul className="space-y-1">
        {NAV.map(({ view: v, icon: Icon }) => {
          const active = view === v || (view === 'notes' && v === 'practice');
          return (
            <li key={v}>
              <a
                href={`#${v}`}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-3 rounded-md px-3 py-2.5 text-[0.95rem] transition-colors',
                  active
                    ? 'bg-sidebar-accent font-semibold text-sidebar-primary'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                )}
              >
                <Icon className="size-[18px]" aria-hidden="true" />
                {t(`nav.${v}`)}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

function useServiceWorker() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    const hadController = !!navigator.serviceWorker.controller;
    const onChange = () => {
      if (!hadController) return;
      toast(t('update.ready'), { duration: Infinity, action: { label: t('update.reload'), onClick: () => location.reload() } });
    };
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
    navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => setReady(true)).catch(() => {});
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onChange);
  }, []);
  return ready;
}

function NetStatus() {
  const online = useOnline();
  const swReady = useServiceWorker();
  const Icon = !online ? WifiOffIcon : swReady ? CloudCheckIcon : WifiIcon;
  const text = !online ? t('offline.now') : swReady ? t('offline.ready') : t('offline.notReady');
  return (
    <p id="net-status" role="status" data-state={!online ? 'offline' : swReady ? 'ready' : 'online'}
      className={cn('flex items-center gap-2 text-xs', !online ? 'font-semibold text-warning' : 'text-muted-foreground')}>
      <Icon className={cn('size-4', swReady && online && 'text-success')} aria-hidden="true" />
      <span className="hidden sm:inline">{text}</span>
      <span className="sr-only sm:hidden">{text}</span>
    </p>
  );
}

function PackPicker() {
  const { packs, packId, rawPack, pack, selectPack, locale } = useApp();
  if (!packs.size) return null;
  const missing = rawPack && !packLocales(rawPack).includes(locale);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <label htmlFor="pack-select" className="hidden text-sm font-medium text-muted-foreground md:block">{t('pack.choose')}</label>
      <Select value={packId ?? ''} onValueChange={(v) => selectPack(v)}>
        <SelectTrigger id="pack-select" className="w-full max-w-md" aria-label={t('pack.choose')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" className="max-h-[min(70vh,32rem)] w-[var(--radix-select-trigger-width)] min-w-72">
          <PackOptions packs={packs} locale={getLocale()} />
        </SelectContent>
      </Select>
      {pack?.level ? <span className="hidden text-xs text-muted-foreground lg:inline">{pack.level}</span> : null}
      {missing ? <span className="sr-only">{t('pack.noTranslation', { lang: LANGUAGES[locale] })}</span> : null}
    </div>
  );
}

function ThemeToggle() {
  const { settings, updateSettings } = useApp();
  const dark = document.documentElement.classList.contains('dark');
  return (
    <Button variant="ghost" size="icon" aria-label={t('set.theme')} title={t('set.theme')}
      onClick={() => updateSettings({ theme: dark ? 'light' : 'dark' })}>
      {dark ? <SunIcon /> : <MoonIcon />}
      <span className="sr-only">{settings.theme}</span>
    </Button>
  );
}

export function App() {
  const { ready, view, pack, settings } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);

  // Move focus to the page heading when the view changes (keyboard and screen-reader users).
  useEffect(() => {
    if (!ready) return;
    window.scrollTo(0, 0);
    requestAnimationFrame(() => document.querySelector('main h2')?.focus({ preventScroll: true }));
  }, [view, ready]);

  // A menu or dialog locks page scrolling while it is open. If one goes away without
  // unlocking (for example the page changed under it), the page would stay stuck, so
  // release any lock that has no open menu or dialog behind it.
  useEffect(() => {
    const release = () => {
      const b = document.body;
      if (!b.hasAttribute('data-scroll-locked')) return;
      if (document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
      b.removeAttribute('data-scroll-locked');
      b.style.removeProperty('overflow');
      b.style.removeProperty('pointer-events');
      b.style.removeProperty('margin-right');
    };
    const id = setInterval(release, 1000);
    window.addEventListener('wheel', release, { passive: true });
    window.addEventListener('touchstart', release, { passive: true });
    window.addEventListener('keydown', release);
    return () => {
      clearInterval(id);
      window.removeEventListener('wheel', release);
      window.removeEventListener('touchstart', release);
      window.removeEventListener('keydown', release);
    };
  }, []);

  const isDark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <TooltipProvider>
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        {t('skip')}
      </a>
      <div className="flex min-h-svh">
        <aside className="no-print sticky top-0 hidden h-svh w-60 shrink-0 flex-col gap-8 bg-sidebar px-3 py-6 text-sidebar-foreground lg:flex">
          <Logo />
          <NavList />
          <p className="mt-auto px-2 font-serif text-sm italic leading-relaxed text-sidebar-foreground/80">{t('app.tagline')}</p>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70 md:px-8">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Menu"><MenuIcon /></Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-4 text-sidebar-foreground">
                <SheetHeader className="p-0 pb-4">
                  <SheetTitle><Logo /></SheetTitle>
                  <SheetDescription className="sr-only">{t('app.tagline')}</SheetDescription>
                </SheetHeader>
                <NavList onNavigate={() => setMenuOpen(false)} />
              </SheetContent>
            </Sheet>
            {PACK_VIEWS.has(view) ? <PackPicker /> : <div className="flex-1 lg:hidden"><Logo onPage /></div>}
            <div className="ml-auto flex items-center gap-2">
              <QuickJump />
              <ProfileSwitcher />
              <NetStatus />
              <ThemeToggle />
            </div>
          </header>

          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none md:px-8">
            {!ready ? null
              : !pack && PACK_VIEWS.has(view)
                ? <p>No content packs could be loaded. Connect once to install them, or import a pack in the Teacher view.</p>
                : <View view={view} />}
          </main>
        </div>
      </div>
      <BackToTop />
      <Toaster theme={isDark ? 'dark' : 'light'} position="bottom-right" />
    </TooltipProvider>
  );
}

function View({ view }) {
  switch (view) {
    case 'learn': return <Learn />;
    case 'practice': return <Practice />;
    case 'explore': return <Explore />;
    case 'notes': return <Notes />;
    case 'tests': return <Tests />;
    case 'progress': return <Progress />;
    case 'teacher': return <Teacher />;
    case 'proof': return <Proof />;
    case 'settings': return <Settings />;
    default: return <Today />;
  }
}

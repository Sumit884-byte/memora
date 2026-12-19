// Getting around quickly: an "On this page" bar for long pages, a jump-to box
// (Ctrl/Cmd+K or "/") for any page or subject, and a back-to-top button.

import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from 'cn';
import { Dialog as D } from 'radix-ui';
import { ArrowUpIcon, SearchIcon, CornerDownLeftIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { localizePack } from '@/packs/registry.js';
import { useApp, PACK_VIEWS } from '../store.jsx';
import { t, getLocale } from '../lib/i18n.js';

/** Scroll to an element below the sticky bars and move focus to it. */
export function jumpTo(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}

/**
 * A sticky row of links to the sections of a long page. The section in view is
 * marked with aria-current. items: { id, label, count? }[]; missing ids are skipped.
 */
export function SectionNav({ items, label = t('nav.onThisPage') }) {
  const [present, setPresent] = useState(items);
  const [active, setActive] = useState(items[0]?.id);
  const key = items.map((i) => i.id).join('|');
  useEffect(() => {
    const found = items.filter((i) => document.getElementById(i.id));
    setPresent(found);
    const obs = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (vis[0]) setActive(vis[0].target.id);
    }, { rootMargin: '-140px 0px -55% 0px' });
    for (const i of found) obs.observe(document.getElementById(i.id));
    return () => obs.disconnect();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (present.length < 2) return null;
  return (
    <nav aria-label={label} className="no-print sticky top-16 z-20 -mx-4 mb-6 border-b bg-background/90 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/75 md:-mx-8 md:px-8">
      <ul className="flex gap-1 overflow-x-auto py-2 [scrollbar-width:thin]">
        {present.map((i) => (
          <li key={i.id} className="shrink-0">
            <a href={`#${i.id}`} aria-current={active === i.id ? 'location' : undefined}
              onClick={(e) => { e.preventDefault(); setActive(i.id); jumpTo(i.id); }}
              className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm transition-colors',
                active === i.id ? 'bg-accent font-semibold text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground')}>
              {i.label}
              {i.count != null ? <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{i.count}</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 1200);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  if (!show) return null;
  return (
    <Button type="button" variant="outline" size="icon" aria-label={t('nav.top')} title={t('nav.top')}
      className="no-print fixed bottom-5 left-5 z-30 size-11 rounded-full shadow-md lg:left-64"
      onClick={() => { window.scrollTo({ top: 0, behavior: 'smooth' }); document.querySelector('main h2')?.focus({ preventScroll: true }); }}>
      <ArrowUpIcon />
    </Button>
  );
}

const PAGES = ['today', 'learn', 'practice', 'explore', 'notes', 'tests', 'progress', 'teacher', 'proof', 'settings'];
const MAX_RESULTS = 12;

/** Words in the query must all appear (in any order) in the text. */
export function matchAll(text, q) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = text.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Ctrl/Cmd+K or "/" opens a box to jump to any page or subject by typing. */
export function QuickJump() {
  const { packs, packId, view, selectPack, go } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const listRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setOpen((o) => !o); }
      else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { if (open) { setQ(''); setSel(0); } }, [open]);

  const all = useMemo(() => {
    const pages = PAGES.map((v) => ({ id: `page:${v}`, kind: 'page', view: v, label: t(`nav.${v}`), hint: t('jump.page') }));
    const subjects = [...packs.values()].map(({ pack }) => {
      const lp = localizePack(pack, getLocale());
      return { id: `pack:${pack.id}`, kind: 'subject', packId: pack.id, label: `${lp.subject}: ${lp.topic}`, hint: pack.id === packId ? t('jump.current') : t('jump.subject') };
    });
    return [...pages, ...subjects];
  }, [packs, packId]);
  const results = (q.trim() ? all.filter((r) => matchAll(`${r.label} ${r.hint}`, q)) : all).slice(0, MAX_RESULTS);
  const total = q.trim() ? all.filter((r) => matchAll(`${r.label} ${r.hint}`, q)).length : all.length;

  const choose = async (r) => {
    if (!r) return;
    setOpen(false);
    if (r.kind === 'page') go(r.view);
    else { await selectPack(r.packId); if (!PACK_VIEWS.has(view)) go('learn'); }
  };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(results.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[sel]); }
  };
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Trigger asChild>
        <Button variant="outline" size="sm" className="h-9 gap-2 text-muted-foreground" aria-keyshortcuts="Control+K Meta+K /">
          <SearchIcon aria-hidden="true" /><span className="hidden md:inline">{t('jump.button')}</span>
          <kbd className="hidden rounded border bg-muted px-1.5 font-sans text-xs md:inline">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          <span className="sr-only md:hidden">{t('jump.button')}</span>
        </Button>
      </D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(92vw,36rem)] -translate-x-1/2 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-xl"
          onOpenAutoFocus={(e) => { e.preventDefault(); document.getElementById('jump-input')?.focus(); }}>
          <D.Title className="sr-only">{t('jump.title')}</D.Title>
          <D.Description className="sr-only">{t('jump.help')}</D.Description>
          <div className="flex items-center gap-2 border-b px-4">
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input id="jump-input" role="combobox" aria-expanded="true" aria-controls="jump-list" aria-autocomplete="list"
              aria-activedescendant={results[sel] ? `jump-${sel}` : undefined} autoComplete="off" spellCheck={false}
              value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} onKeyDown={onKeyDown}
              placeholder={t('jump.placeholder')} className="h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground" />
          </div>
          <ul id="jump-list" role="listbox" ref={listRef} aria-label={t('jump.title')} className="max-h-[min(60vh,26rem)] overflow-y-auto p-2">
            {results.map((r, i) => (
              <li key={r.id} id={`jump-${i}`} role="option" aria-selected={i === sel}
                onMouseMove={() => setSel(i)} onClick={() => choose(r)}
                className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2.5 text-sm', i === sel && 'bg-accent')}>
                <span className="min-w-0 truncate">{r.label}</span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">{r.hint}{i === sel ? <CornerDownLeftIcon className="size-3.5" aria-hidden="true" /> : null}</span>
              </li>
            ))}
            {!results.length ? <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t('list.noMatch', { q })}</li> : null}
          </ul>
          <p role="status" className="border-t px-4 py-2 text-xs text-muted-foreground">
            {total > results.length ? t('jump.more', { n: total - results.length }) : t('jump.keys')}
          </p>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

// App-wide state: loaded packs, the selected subject and its engine state,
// settings, and hash-based navigation. Engine functions mutate the state
// object they are given; call commit() afterwards to save and re-render.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { db, requestPersistence } from '@/storage/db.js';
import { loadPacks, localizePack } from '@/packs/registry.js';
import { createState, ensureState } from '@/engine/index.js';
import { DAY } from '@/engine/reviewScheduler.js';
import { setLocale, LANGUAGES } from './lib/i18n.js';
import { DEFAULT_SETTINGS, applySettings, speech } from './lib/a11y.js';

export const VIEWS = ['today', 'learn', 'practice', 'explore', 'notes', 'tests', 'progress', 'teacher', 'settings'];
export const PACK_VIEWS = new Set(['learn', 'practice', 'explore', 'notes', 'tests', 'progress']);

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const hashView = () => {
  const v = location.hash.slice(1);
  return VIEWS.includes(v) ? v : 'today';
};

export function AppProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [packs, setPacks] = useState(new Map());
  const [packId, setPackId] = useState(null);
  const [state, setState] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [locale, setLoc] = useState('en');
  const [view, setView] = useState(hashView);
  const [focus, setFocus] = useState(null); // { label, ids: Set } for focused practice
  const [version, setVersion] = useState(0);
  const refs = useRef({});
  refs.current = { packId, state, settings, packs };

  const rawPack = packs.get(packId)?.pack ?? null;
  const pack = useMemo(() => (rawPack ? localizePack(rawPack, locale) : null), [rawPack, locale]);

  const now = useCallback(() => Date.now() + (settings.clockOffsetDays ?? 0) * DAY, [settings.clockOffsetDays]);

  const commit = useCallback(async () => {
    setVersion((v) => v + 1);
    const { packId: id, state: st } = refs.current;
    if (id && st) await db.put('progress', id, st);
  }, []);

  const selectPack = useCallback(async (id, available = refs.current.packs) => {
    const entry = available.get(id) ?? [...available.values()][0];
    if (!entry) {
      setPackId(null);
      setState(null);
      return;
    }
    const saved = await db.get('progress', entry.pack.id);
    const st = saved ? ensureState(entry.pack, saved) : createState(entry.pack, Date.now() + (refs.current.settings.clockOffsetDays ?? 0) * DAY);
    setPackId(entry.pack.id);
    setState(st);
    setFocus(null);
    await db.put('settings', 'lastPack', entry.pack.id);
  }, []);

  const reloadPacks = useCallback(async () => {
    const p = await loadPacks();
    setPacks(p);
    return p;
  }, []);

  const updateSettings = useCallback(async (patch) => {
    const next = { ...refs.current.settings, ...patch };
    setSettings(next);
    applySettings(next);
    if (patch.locale) {
      setLocale(patch.locale);
      setLoc(patch.locale);
    }
    await db.put('settings', 'settings', next);
  }, []);

  const resetAll = useCallback(async () => {
    for (const store of ['progress', 'packs', 'settings', 'summaries', 'tests']) await db.clear(store);
    setSettings(DEFAULT_SETTINGS);
    applySettings(DEFAULT_SETTINGS);
    const p = await reloadPacks();
    await selectPack(null, p);
  }, [reloadPacks, selectPack]);

  const replaceState = useCallback(async (st) => {
    setState(st);
    refs.current.state = st;
    setVersion((v) => v + 1);
    if (refs.current.packId) await db.put('progress', refs.current.packId, st);
  }, []);

  const go = useCallback((v) => {
    if (location.hash === `#${v}`) setView(v);
    else location.hash = v;
  }, []);

  // Boot
  useEffect(() => {
    (async () => {
      const saved = await db.get('settings', 'settings');
      const s = { ...DEFAULT_SETTINGS, ...(saved ?? {}) };
      const browserLang = (navigator.language || 'en').slice(0, 2);
      const loc = s.locale ?? (LANGUAGES[browserLang] ? browserLang : 'en');
      setLocale(loc);
      setLoc(loc);
      setSettings(s);
      applySettings(s);
      const p = await reloadPacks();
      await selectPack(await db.get('settings', 'lastPack'), p);
      requestPersistence();
      setReady(true);
    })();
    const onHash = () => {
      speech.stop();
      setView(hashView());
    };
    window.addEventListener('hashchange', onHash);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => applySettings(refs.current.settings);
    mq.addEventListener?.('change', onScheme);
    return () => {
      window.removeEventListener('hashchange', onHash);
      mq.removeEventListener?.('change', onScheme);
    };
  }, [reloadPacks, selectPack]);

  const value = {
    ready, packs, packId, rawPack, pack, state, settings, locale, view, focus, version,
    now, commit, replaceState, selectPack, reloadPacks, updateSettings, resetAll, go, setFocus,
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

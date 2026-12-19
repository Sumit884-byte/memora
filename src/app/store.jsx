// App-wide state: loaded packs, active learner profile (with isolated IndexedDB),
// selected subject and its engine state, assignments, settings, and hash-based navigation.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { db, requestPersistence } from '@/storage/db.js';
import {
  listProfiles,
  createProfile,
  removeProfile,
  touchProfile,
  dbNameForProfile,
  getSavedActiveProfileId,
  setSavedActiveProfileId,
  DEFAULT_PROFILE_ID,
} from '@/storage/profiles.js';
import { loadPacks, localizePack } from '@/packs/registry.js';
import { createState, ensureState } from '@/engine/index.js';
import { DAY } from '@/engine/reviewScheduler.js';
import { setLocale, LANGUAGES } from './lib/i18n.js';
import { DEFAULT_SETTINGS, applySettings, speech } from './lib/a11y.js';

export const VIEWS = ['today', 'learn', 'practice', 'explore', 'notes', 'tests', 'progress', 'teacher', 'proof', 'settings'];
export const PACK_VIEWS = new Set(['learn', 'practice', 'explore', 'notes', 'tests', 'progress', 'proof']);

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const hashView = () => {
  const v = location.hash.slice(1);
  return VIEWS.includes(v) ? v : 'today';
};

export function AppProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [profiles, setProfiles] = useState([]);
  const [activeProfile, setActiveProfile] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [packs, setPacks] = useState(new Map());
  const [packId, setPackId] = useState(null);
  const [state, setState] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [locale, setLoc] = useState('en');
  const [view, setView] = useState(hashView);
  const [focus, setFocus] = useState(null);
  const [version, setVersion] = useState(0);
  const refs = useRef({});
  refs.current = { packId, state, settings, packs, activeProfile };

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
    const st = saved
      ? ensureState(entry.pack, saved)
      : createState(entry.pack, Date.now() + (refs.current.settings.clockOffsetDays ?? 0) * DAY);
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

  const loadProfileData = useCallback(async () => {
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
    const asgs = (await db.getAll('assignments')) ?? [];
    setAssignments(asgs.sort((a, b) => (b.receivedAt ?? 0) - (a.receivedAt ?? 0)));
  }, [reloadPacks, selectPack]);

  const refreshProfiles = useCallback(async () => {
    const list = await listProfiles();
    setProfiles(list);
    setActiveProfile((cur) => list.find((p) => p.id === cur?.id) ?? list[0] ?? null);
    return list;
  }, []);

  const switchProfile = useCallback(async (profileId) => {
    const list = await listProfiles();
    const target = list.find((p) => p.id === profileId) ?? list[0];
    if (!target) return;
    await db.switchDatabase(target.dbName || dbNameForProfile(target.id));
    await touchProfile(target.id);
    setSavedActiveProfileId(target.id);
    const refreshed = await listProfiles();
    setProfiles(refreshed);
    setActiveProfile(refreshed.find((p) => p.id === target.id) ?? target);
    await loadProfileData();
  }, [loadProfileData]);

  const addProfile = useCallback(async (input) => {
    const created = await createProfile(input);
    await refreshProfiles();
    return created;
  }, [refreshProfiles]);

  const deleteProfile = useCallback(async (profileId) => {
    await removeProfile(profileId);
    const list = await refreshProfiles();
    if (refs.current.activeProfile?.id === profileId) {
      await switchProfile(list[0]?.id ?? DEFAULT_PROFILE_ID);
    }
  }, [refreshProfiles, switchProfile]);

  const addAssignment = useCallback(async (assignment) => {
    const record = { ...assignment, receivedAt: Date.now() };
    await db.put('assignments', record.id, record);
    const all = (await db.getAll('assignments')) ?? [];
    setAssignments(all.sort((a, b) => (b.receivedAt ?? 0) - (a.receivedAt ?? 0)));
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
    for (const store of ['progress', 'packs', 'settings', 'summaries', 'tests', 'assignments']) await db.clear(store);
    setSettings(DEFAULT_SETTINGS);
    setAssignments([]);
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
      const list = await listProfiles();
      setProfiles(list);
      const savedId = getSavedActiveProfileId();
      const chosen = list.find((p) => p.id === savedId && !p.pinHash)
        ?? list.find((p) => !p.pinHash)
        ?? list[0];
      if (chosen) {
        await db.switchDatabase(chosen.dbName || dbNameForProfile(chosen.id));
        setActiveProfile(chosen);
      }
      await loadProfileData();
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
  }, [loadProfileData]);

  const value = {
    ready, packs, packId, rawPack, pack, state, settings, locale, view, focus, version,
    profiles, activeProfile, assignments,
    now, commit, replaceState, selectPack, reloadPacks, updateSettings, resetAll, go, setFocus,
    switchProfile, addProfile, deleteProfile, refreshProfiles, addAssignment,
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

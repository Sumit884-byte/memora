// Multi-learner shared-device profile registry.
// Stores ONLY profile display names, role, avatar color, and optional salted SHA-256 PIN hashes.
// Each learner's study data lives in its own separate IndexedDB database.

import { DEFAULT_DB_NAME, deleteLearnerDatabase } from './db.js';

const REGISTRY_DB = 'memora-profiles';
const REGISTRY_VERSION = 1;
const STORE = 'profiles';
const ACTIVE_KEY = 'memora_active_profile';
const AVATAR_COLORS = ['#0f766e', '#0369a1', '#4338ca', '#b45309', '#047857', '#be123c', '#334155'];

let registryPromise = null;
const memoryRegistry = new Map();
let useMemoryRegistry = false;

export const DEFAULT_PROFILE_ID = 'default';

export function dbNameForProfile(profileId) {
  return profileId === DEFAULT_PROFILE_ID ? DEFAULT_DB_NAME : `memora-learner-${profileId}`;
}

export function makeInitials(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function randomSalt(bytesLen = 12) {
  const buf = new Uint8Array(bytesLen);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPin(pin, salt = randomSalt()) {
  const enc = new TextEncoder();
  const data = enc.encode(`${salt}:${String(pin)}:memora-pin-v1`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { hash, salt };
}

export async function verifyPin(profile, pin) {
  if (!profile?.pinHash || !profile?.pinSalt) return true;
  if (!/^\d{4}$/.test(String(pin ?? ''))) return false;
  const { hash } = await hashPin(pin, profile.pinSalt);
  return hash === profile.pinHash;
}

function openRegistry() {
  if (registryPromise) return registryPromise;
  registryPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      useMemoryRegistry = true;
      return resolve(null);
    }
    const req = indexedDB.open(REGISTRY_DB, REGISTRY_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      useMemoryRegistry = true;
      resolve(null);
    };
  });
  return registryPromise;
}

function regRun(mode, fn) {
  return openRegistry().then((db) => {
    if (useMemoryRegistry || !db) return fn(null, memoryRegistry);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  });
}

export async function listProfiles() {
  let rows = await regRun('readonly', (os, mem) => (os ? os.getAll() : [...mem.values()]));
  if (!rows || !rows.length) {
    const def = {
      id: DEFAULT_PROFILE_ID,
      name: 'Learner 1',
      role: 'student',
      color: AVATAR_COLORS[0],
      initials: 'L1',
      dbName: DEFAULT_DB_NAME,
      pinHash: null,
      pinSalt: null,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    };
    await regRun('readwrite', (os, mem) => (os ? os.put(def) : mem.set(def.id, def)));
    rows = [def];
  }
  return rows.sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0));
}

export async function createProfile({ name, role = 'student', pin = '' }) {
  const trimmed = String(name ?? '').trim();
  if (!trimmed) throw new Error('Enter a learner name.');
  if (pin && !/^\d{4}$/.test(pin)) throw new Error('Optional PIN must be exactly 4 digits.');
  const existing = await listProfiles();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const pinData = pin ? await hashPin(pin) : null;
  const profile = {
    id,
    name: trimmed,
    role: role === 'teacher' ? 'teacher' : 'student',
    color: AVATAR_COLORS[existing.length % AVATAR_COLORS.length],
    initials: makeInitials(trimmed),
    dbName: dbNameForProfile(id),
    pinHash: pinData?.hash ?? null,
    pinSalt: pinData?.salt ?? null,
    createdAt: Date.now(),
    lastActiveAt: Date.now(),
  };
  await regRun('readwrite', (os, mem) => (os ? os.put(profile) : mem.set(profile.id, profile)));
  return profile;
}

export async function updateProfilePin(profileId, newPin) {
  const list = await listProfiles();
  const target = list.find((p) => p.id === profileId);
  if (!target) return null;
  if (newPin && !/^\d{4}$/.test(newPin)) throw new Error('PIN must be 4 digits.');
  const pinData = newPin ? await hashPin(newPin) : null;
  const updated = {
    ...target,
    pinHash: pinData?.hash ?? null,
    pinSalt: pinData?.salt ?? null,
  };
  await regRun('readwrite', (os, mem) => (os ? os.put(updated) : mem.set(updated.id, updated)));
  return updated;
}

export async function renameProfile(profileId, newName) {
  const trimmed = String(newName ?? '').trim();
  if (!trimmed) throw new Error('Name cannot be empty.');
  const list = await listProfiles();
  const target = list.find((p) => p.id === profileId);
  if (!target) return null;
  const updated = { ...target, name: trimmed, initials: makeInitials(trimmed) };
  await regRun('readwrite', (os, mem) => (os ? os.put(updated) : mem.set(updated.id, updated)));
  return updated;
}

export async function touchProfile(profileId) {
  const list = await listProfiles();
  const target = list.find((p) => p.id === profileId);
  if (!target) return;
  const updated = { ...target, lastActiveAt: Date.now() };
  await regRun('readwrite', (os, mem) => (os ? os.put(updated) : mem.set(updated.id, updated)));
}

export async function removeProfile(profileId) {
  if (profileId === DEFAULT_PROFILE_ID) {
    throw new Error('The primary default profile cannot be deleted (clear its data in Settings instead).');
  }
  const dbName = dbNameForProfile(profileId);
  await regRun('readwrite', (os, mem) => (os ? os.delete(profileId) : mem.delete(profileId)));
  await deleteLearnerDatabase(dbName);
}

export function getSavedActiveProfileId() {
  try {
    return localStorage.getItem(ACTIVE_KEY) || DEFAULT_PROFILE_ID;
  } catch {
    return DEFAULT_PROFILE_ID;
  }
}

export function setSavedActiveProfileId(profileId) {
  try {
    localStorage.setItem(ACTIVE_KEY, profileId);
  } catch {
    /* ignore storage errors */
  }
}

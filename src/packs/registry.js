// Loads built-in packs (shipped files, cached by the service worker) and
// teacher-imported packs (IndexedDB). Handles pack-level translations and
// compact export/import.

import { db } from '../storage/db.js';
import { validatePack } from './validate.js';

export async function loadPacks() {
  const packs = new Map();
  try {
    const index = await (await fetch('packs/index.json')).json();
    const loaded = await Promise.all(index.packs.map(async (p) => {
      try {
        const pack = await (await fetch(`packs/${p.file}`)).json();
        return validatePack(pack).errors.length ? null : pack;
      } catch {
        return null;
      }
    }));
    for (const pack of loaded) if (pack) packs.set(pack.id, { pack, source: 'built-in' });
  } catch {
    /* offline and not cached yet: imported packs still load */
  }
  for (const pack of (await db.getAll('packs')) ?? []) {
    packs.set(pack.id, { pack, source: 'imported' });
  }
  return packs;
}

/**
 * Apply a pack's own translations for a locale. Returns a new pack object;
 * untranslated strings keep the pack's original language.
 */
export function localizePack(pack, locale) {
  if (!locale || locale === pack.locale) return pack;
  const t = pack.translations?.[locale];
  if (!t) return pack;
  const p = structuredClone(pack);
  const tr = (key, fallback) => (typeof t[key] === 'string' && t[key] ? t[key] : fallback);
  for (const f of ['subject', 'topic', 'description', 'level']) if (p[f]) p[f] = tr(f, p[f]);
  for (const s of p.skills) {
    s.name = tr(`skills.${s.id}.name`, s.name);
    if (s.description) s.description = tr(`skills.${s.id}.description`, s.description);
  }
  p.prerequisites.forEach((pr, i) => {
    if (pr.why) pr.why = tr(`prerequisites.${i}.why`, tr(`prerequisites.${pr.skill}.why`, pr.why));
  });
  for (const q of [...p.questions, ...p.transferQuestions]) {
    const k = `questions.${q.id}`;
    for (const f of ['prompt', 'explanation', 'hint', 'context']) if (q[f]) q[f] = tr(`${k}.${f}`, q[f]);
    for (const c of q.choices ?? []) c.text = tr(`${k}.choices.${c.id}`, c.text);
    if (q.figure) {
      q.figure.alt = tr(`${k}.figure.alt`, q.figure.alt);
      if (q.figure.text) q.figure.text = tr(`${k}.figure.text`, q.figure.text);
      if (q.figure.source) q.figure.source = tr(`${k}.figure.source`, q.figure.source);
      if (q.figure.items) q.figure.items = q.figure.items.map((x, i) => tr(`${k}.figure.items.${i}`, x));
      if (q.figure.columns) q.figure.columns = q.figure.columns.map((x, i) => tr(`${k}.figure.columns.${i}`, x));
      if (q.figure.rows) q.figure.rows = q.figure.rows.map((r, i) => r.map((x, j) => tr(`${k}.figure.rows.${i}.${j}`, x)));
    }
  }
  for (const m of p.misconceptions) {
    m.label = tr(`misconceptions.${m.id}.label`, m.label);
    m.description = tr(`misconceptions.${m.id}.description`, m.description);
  }
  for (const iv of p.interventions) {
    const k = `interventions.${iv.id}`;
    iv.title = tr(`${k}.title`, iv.title);
    iv.steps = iv.steps.map((s, i) => tr(`${k}.steps.${i}`, s));
    if (iv.workedExample) iv.workedExample = tr(`${k}.workedExample`, iv.workedExample);
    if (iv.tryIt) iv.tryIt.prompt = tr(`${k}.tryIt.prompt`, iv.tryIt.prompt);
    iv.reteach = tr(`${k}.reteach`, iv.reteach);
  }
  p.accessibilityNotes = p.accessibilityNotes.map((n, i) => tr(`accessibilityNotes.${i}`, n));
  return p;
}

/** Locales a pack can be shown in. */
export function packLocales(pack) {
  return [pack.locale, ...Object.keys(pack.translations ?? {})];
}

// ---- Compact export / import -------------------------------------------

export async function exportPackBlob(pack, { compress = true } = {}) {
  const json = JSON.stringify(pack);
  if (compress && typeof CompressionStream !== 'undefined') {
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
    return { blob: await new Response(stream).blob(), filename: `${pack.id}.memora.json.gz` };
  }
  return { blob: new Blob([json], { type: 'application/json' }), filename: `${pack.id}.memora.json` };
}

export async function readJsonFile(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const gz = head[0] === 0x1f && head[1] === 0x8b;
  let text;
  if (gz) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed files.');
    text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  } else {
    text = await file.text();
  }
  return JSON.parse(text);
}

export async function importPack(file) {
  const pack = await readJsonFile(file);
  const { errors, warnings } = validatePack(pack);
  if (errors.length) return { ok: false, errors, warnings };
  await db.put('packs', pack.id, pack);
  return { ok: true, pack, warnings };
}

/** Save a pack object (e.g. one drafted by the AI pack builder) after validating it. */
export async function savePack(pack) {
  const { errors, warnings } = validatePack(pack);
  if (errors.length) return { ok: false, errors, warnings };
  await db.put('packs', pack.id, pack);
  return { ok: true, pack, warnings };
}

export async function removeImportedPack(id) {
  await db.delete('packs', id);
}

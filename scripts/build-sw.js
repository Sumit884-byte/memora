#!/usr/bin/env node
// Writes dist/sw.js: the service-worker template with a precache list of every
// file in the build, and a version derived from their contents so any change
// installs a fresh cache.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '..', 'dist');

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.name.startsWith('.')) continue;
    if (e.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const files = (await walk(dist))
  .map((f) => path.relative(dist, f).split(path.sep).join('/'))
  .filter((f) => f !== 'sw.js')
  .sort();

const hash = createHash('sha256');
for (const f of files) hash.update(f).update(await readFile(path.join(dist, f)));
const version = `memora-${hash.digest('hex').slice(0, 12)}`;

const template = await readFile(path.join(here, 'sw-template.js'), 'utf8');
const assets = ['./', ...files];
const sw = template
  .replace("'__VERSION__'", JSON.stringify(version))
  .replace('__ASSETS__', JSON.stringify(assets, null, 2));
await writeFile(path.join(dist, 'sw.js'), sw);
console.log(`dist/sw.js: ${version}, ${assets.length} files precached`);

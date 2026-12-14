#!/usr/bin/env node
// Validates every pack listed in packs/index.json (strict authoring targets),
// or the files given as arguments.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validatePack } from '../src/packs/validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let files = process.argv.slice(2);
if (!files.length) {
  const index = JSON.parse(await readFile(path.join(root, 'public/packs/index.json'), 'utf8'));
  files = index.packs.map((p) => path.join(root, 'public/packs', p.file));
}

let failed = false;
for (const f of files) {
  let pack;
  try {
    pack = JSON.parse(await readFile(f, 'utf8'));
  } catch (e) {
    console.error(`✗ ${f}: ${e.message}`);
    failed = true;
    continue;
  }
  const { errors, warnings } = validatePack(pack, { strict: true });
  if (errors.length) {
    failed = true;
    console.error(`✗ ${path.basename(f)} (${errors.length} problem${errors.length > 1 ? 's' : ''})`);
    for (const e of errors) console.error(`   - ${e}`);
  } else {
    console.log(`✓ ${path.basename(f)}: ${pack.questions.length} questions, ${pack.transferQuestions.length} transfer, ${pack.misconceptions.length} misconceptions`);
  }
  for (const w of warnings) console.warn(`   ! ${w}`);
}
process.exit(failed ? 1 : 0);

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack } from '../src/packs/validate.js';
import { createState, next, submit, skillStatus } from '../src/engine/index.js';
import { checkAnswer } from '../src/engine/answerMatching.js';
import { aggregate } from '../src/engine/insights.js';
import { syntheticCohort, mulberry32 } from '../src/engine/simulate.js';
import { MINUTE } from '../src/engine/reviewScheduler.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const index = JSON.parse(readFileSync(path.join(root, 'public/packs/index.json'), 'utf8'));
const packs = index.packs.map((p) => JSON.parse(readFileSync(path.join(root, 'public/packs', p.file), 'utf8')));
const T0 = Date.UTC(2026, 0, 5, 9);

test('five subject packs ship, covering science, maths, reading, history and a language', () => {
  assert.equal(packs.length, 5);
  const subjects = packs.map((p) => p.subject.toLowerCase()).join(' ');
  for (const s of ['science', 'math', 'reading', 'history', 'language']) assert.ok(subjects.includes(s), s);
});

for (const pack of packs) {
  test(`${pack.id}: passes strict validation`, () => {
    const { errors } = validatePack(pack, { strict: true });
    assert.deepEqual(errors, []);
  });

  test(`${pack.id}: every authored answer and error pattern behaves as intended`, () => {
    for (const q of [...pack.questions, ...pack.transferQuestions]) {
      if (q.kind === 'short') {
        for (const a of q.accept) assert.ok(checkAnswer(q, a).correct, `${q.id} accept "${a}"`);
        for (const ep of q.errorPatterns ?? []) {
          for (const a of ep.answers) assert.ok(!checkAnswer(q, a).correct, `${q.id}: error pattern "${a}" is also accepted as correct`);
        }
      } else {
        assert.ok(checkAnswer(q, q.answer).correct);
      }
    }
  });

  test(`${pack.id}: a consistent learner reaches durable mastery in every skill through the generic engine`, () => {
    const state = createState(pack, T0);
    const rng = mulberry32(11);
    let now = T0;
    for (let i = 0; i < 800; i++) {
      const step = next(pack, state, now, rng);
      if (step.done) {
        if (!step.nextDueAt) break;
        now = step.nextDueAt + MINUTE;
        continue;
      }
      const q = step.question;
      submit(pack, state, { questionId: q.id, response: q.kind === 'choice' ? q.answer : q.accept[0], confidence: 'high', mode: step.mode }, now);
      now += MINUTE;
    }
    for (const s of pack.skills) assert.equal(skillStatus(state.skills[s.id]).status, 'durable', s.id);
  });

  test(`${pack.id}: synthetic class produces aggregate insight with reteach suggestions`, () => {
    const a = aggregate(pack, syntheticCohort(pack, { size: 12 }));
    assert.equal(a.n, 12);
    assert.ok(a.reteach.length > 0);
    for (const r of a.reteach) assert.ok(r.activity.length > 0);
  });
}

test('the science pack ships a complete Spanish translation', () => {
  const sci = packs.find((p) => p.id === 'science-ecosystems');
  const es = sci.translations?.es;
  assert.ok(es);
  for (const q of [...sci.questions, ...sci.transferQuestions]) {
    assert.ok(es[`questions.${q.id}.prompt`], q.id);
    assert.ok(es[`questions.${q.id}.explanation`], q.id);
    for (const c of q.choices ?? []) assert.ok(es[`questions.${q.id}.choices.${c.id}`], `${q.id}.${c.id}`);
  }
  for (const iv of sci.interventions) iv.steps.forEach((_, i) => assert.ok(es[`interventions.${iv.id}.steps.${i}`]));
});

test('the generated service worker precaches every built file', () => {
  const dist = path.join(root, 'dist');
  const sw = readFileSync(path.join(dist, 'sw.js'), 'utf8');
  const list = JSON.parse(sw.match(/const ASSETS = (\[[\s\S]*?\]);/)[1]);
  const listed = new Set(list);
  const walk = (dir) => readdirSync(path.join(dist, dir)).flatMap((f) => {
    const rel = dir ? `${dir}/${f}` : f;
    return statSync(path.join(dist, rel)).isDirectory() ? walk(rel) : [rel];
  });
  const shipped = walk('').filter((f) => f !== 'sw.js');
  for (const f of ['index.html', 'manifest.webmanifest', 'packs/index.json', 'icons/icon-192.png']) assert.ok(shipped.includes(f), `build is missing ${f}`);
  assert.ok(shipped.some((f) => /^assets\/.+\.js$/.test(f)) && shipped.some((f) => /^assets\/.+\.css$/.test(f)), 'build has a JS and a CSS bundle');
  for (const f of shipped) assert.ok(listed.has(f), `sw.js does not precache ${f}`);
  for (const f of listed) if (f !== './') assert.ok(shipped.includes(f), `sw.js lists missing file ${f}`);
  assert.match(sw, /const VERSION = "memora-[0-9a-f]{12}"/);
});

test('the app makes no network requests to other origins', () => {
  const remote = /https?:\/\/(?!localhost|x['/])/;
  const strip = (text) => text.replace(/http:\/\/www\.w3\.org\/[^"']*/g, '');
  // Our own source: no remote URLs at all.
  const sources = ['index.html', 'scripts/sw-template.js', 'src/index.css',
    ...readdirSync(path.join(root, 'src'), { recursive: true }).filter((f) => /\.(js|jsx|css)$/.test(f)).map((f) => `src/${f}`)];
  for (const f of sources) assert.ok(!remote.test(strip(readFileSync(path.join(root, f), 'utf8'))), `${f} references a remote URL`);
  // The built bundle (which includes libraries): nothing is loaded from another origin.
  // Library error-message links (react.dev/errors etc.) are text, not requests.
  const dist = path.join(root, 'dist');
  const built = readdirSync(dist, { recursive: true }).filter((f) => /\.(js|css|html)$/.test(f));
  for (const f of built) {
    const text = readFileSync(path.join(dist, f), 'utf8');
    assert.ok(!/(fetch\(|url\(|src=|href=|import\(|@import\s)\s*["'`]?https?:/.test(text), `dist/${f} loads a remote resource`);
  }
});

test('English and Spanish interface strings have the same keys', async () => {
  const src = readFileSync(path.join(root, 'src/app/lib/i18n.js'), 'utf8');
  const block = (lang) => {
    const start = src.indexOf(`  ${lang}: {`);
    const end = src.indexOf('\n  },', start);
    return new Set([...src.slice(start, end).matchAll(/^\s+'([\w.-]+)':/gm)].map((m) => m[1]));
  };
  const en = block('en');
  const es = block('es');
  assert.ok(en.size > 50);
  assert.deepEqual([...en].filter((k) => !es.has(k)), []);
  assert.deepEqual([...es].filter((k) => !en.has(k)), []);
});

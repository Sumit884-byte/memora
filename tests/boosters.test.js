import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, submit } from '../src/engine/index.js';
import { dailySet, dailyProgress, boosterIds, buildNotes, questionMisconceptions, DAILY_SIZE } from '../src/engine/boosters.js';
import { buildTest } from '../src/engine/tests.js';
import { isUnlocked } from '../src/engine/masteryRules.js';
import { DAY, MINUTE } from '../src/engine/reviewScheduler.js';

const music = JSON.parse(readFileSync(new URL('./fixtures/music-pack.json', import.meta.url)));
const index = JSON.parse(readFileSync(new URL('../public/packs/index.json', import.meta.url)));
const packs = index.packs.map((p) => JSON.parse(readFileSync(new URL(`../public/packs/${p.file}`, import.meta.url))));
const T0 = new Date(2026, 0, 5, 9).getTime(); // local time: daily sets follow the local calendar day

const wrongAnswer = (q) => (q.kind === 'choice' ? q.choices.find((c) => c.id !== q.answer).id : 'zzz');
const rightAnswer = (q) => (q.kind === 'choice' ? q.answer : q.accept[0]);

test("today's set is fixed for the day, unlocked only, and changes the next day", () => {
  for (const pack of [music, ...packs]) {
    const state = createState(pack, T0);
    const a = dailySet(pack, state, T0);
    const open = pack.questions.filter((q) => q.skills.every((s) => isUnlocked(pack, state, s))).length;
    assert.equal(a.ids.length, Math.min(DAILY_SIZE, open), pack.id);
    assert.equal(new Set(a.ids).size, a.ids.length, `${pack.id}: no duplicates`);
    const byId = new Map(pack.questions.map((q) => [q.id, q]));
    for (const id of a.ids) assert.ok(byId.get(id).skills.every((s) => isUnlocked(pack, state, s)), `${pack.id}: ${id} is unlocked`);
    // Answering during the day does not reshuffle the set.
    const q = byId.get(a.ids[0]);
    submit(pack, state, { questionId: q.id, response: wrongAnswer(q), confidence: 'high' }, T0 + MINUTE);
    assert.deepEqual(dailySet(pack, state, T0 + 2 * 60 * MINUTE).ids, a.ids);
    // A new day makes a new set, led by the due mistake.
    const b = dailySet(pack, state, T0 + DAY);
    assert.equal(b.day !== a.day, true);
    assert.equal(b.ids[0], q.id, `${pack.id}: due work comes first`);
  }
});

test("today's progress counts set questions answered today only", () => {
  const pack = packs[0];
  const state = createState(pack, T0);
  const d = dailySet(pack, state, T0);
  const byId = new Map(pack.questions.map((q) => [q.id, q]));
  for (const id of d.ids.slice(0, 3)) submit(pack, state, { questionId: id, response: rightAnswer(byId.get(id)), confidence: 'medium' }, T0 + MINUTE);
  assert.deepEqual(dailyProgress(state, d, T0 + 2 * MINUTE), { done: d.ids.slice(0, 3), total: d.ids.length });
  assert.equal(dailyProgress(state, d, T0 + DAY).done.length, 0);
});

test('booster targets the weakest skill and the misconceptions this learner has shown', () => {
  const pack = packs.find((p) => p.id === 'math-fractions');
  const state = createState(pack, T0);
  // Show one misconception several times.
  const withMis = pack.questions.filter((q) => questionMisconceptions(q).length && q.skills.every((s) => isUnlocked(pack, state, s)));
  const target = questionMisconceptions(withMis[0])[0];
  let t = T0;
  for (const q of withMis.filter((x) => questionMisconceptions(x).includes(target)).slice(0, 3)) {
    const bad = q.kind === 'choice' ? q.choices.find((c) => c.misconception === target)?.id : q.errorPatterns.find((p) => p.misconception === target)?.answers[0];
    if (bad) submit(pack, state, { questionId: q.id, response: bad, confidence: 'high' }, (t += MINUTE));
  }
  assert.ok((state.misconceptionCounts[target] ?? 0) > 0);
  const ids = boosterIds(pack, state, t + MINUTE);
  assert.ok(ids.length > 0 && ids.length <= 10);
  const byId = new Map(pack.questions.map((q) => [q.id, q]));
  assert.ok(questionMisconceptions(byId.get(ids[0])).includes(target) || byId.get(ids[0]).skills.some((s) => state.skills[s].p < 0.5));
  for (const id of ids) assert.ok(byId.get(id).skills.every((s) => isUnlocked(pack, state, s)), `${id} is unlocked`);
});

test('revision notes cover every skill of every pack, with mistakes and a solved example', () => {
  for (const pack of packs) {
    const notes = buildNotes(pack);
    assert.deepEqual(notes.map((n) => n.id), pack.skills.map((s) => s.id));
    for (const n of notes) {
      assert.ok(n.solved?.answer, `${pack.id}/${n.id} has a solved example`);
      for (const m of n.mistakes) assert.ok(m.fix, `${pack.id}/${m.id} has a fix`);
    }
    assert.ok(notes.some((n) => n.mistakes.length), `${pack.id}: some skill lists mistakes`);
  }
});

test('a test can be built from a chosen set of questions', () => {
  const pack = packs[0];
  const state = createState(pack, T0);
  const only = pack.questions.slice(0, 4).map((q) => q.id);
  const test = buildTest(pack, state, { count: 10, only }, Math.random, T0);
  assert.equal(test.questionIds.length, 4);
  assert.ok(test.questionIds.every((id) => only.includes(id)));
});

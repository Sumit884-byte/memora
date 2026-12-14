import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, next, submit } from '../src/engine/index.js';
import { questionSets, mistakeIds, toggleBookmark, packStats, dueSummary, activityByDay, weeklyTotals } from '../src/engine/practiceSets.js';
import { buildTest, finishTest, timeUp } from '../src/engine/tests.js';
import { buildCards, cardStatus, setCardStatus } from '../src/engine/cards.js';
import { mulberry32 } from '../src/engine/simulate.js';
import { validatePack } from '../src/packs/validate.js';
import { DAY, MINUTE } from '../src/engine/reviewScheduler.js';

const music = JSON.parse(readFileSync(new URL('./fixtures/music-pack.json', import.meta.url)));
const T0 = Date.UTC(2026, 0, 5, 9);

test('question sets group by difficulty, mistakes and bookmarks', () => {
  const state = createState(music, T0);
  submit(music, state, { questionId: 'nv-1', response: 'a', confidence: 'low' }, T0);
  submit(music, state, { questionId: 'nv-2', response: 'a', confidence: 'low' }, T0 + MINUTE);
  toggleBookmark(state, 'bm-3');
  const sets = questionSets(music, state);
  assert.ok(sets.beginner.includes('nv-1'));
  assert.ok(sets.stretch.every((id) => music.questions.find((q) => q.id === id).difficulty === 3));
  assert.deepEqual(sets.mistakes, ['nv-1']);
  assert.deepEqual(sets.bookmarked, ['bm-3']);
  assert.equal(toggleBookmark(state, 'bm-3'), false);
  assert.deepEqual(questionSets(music, state).bookmarked, []);
  assert.equal(sets.transfer.length, 2);
});

test('a corrected mistake leaves the mistakes set', () => {
  const state = createState(music, T0);
  submit(music, state, { questionId: 'nv-1', response: 'a', confidence: 'low' }, T0);
  assert.deepEqual(mistakeIds(music, state), ['nv-1']);
  submit(music, state, { questionId: 'nv-1', response: 'b', confidence: 'low' }, T0 + DAY);
  assert.deepEqual(mistakeIds(music, state), []);
});

test('focused practice stays inside the chosen set and marks repeats honestly', () => {
  const state = createState(music, T0);
  const only = new Set(['bm-1', 'bm-2']);
  const s1 = next(music, state, T0, mulberry32(1), { only });
  assert.equal(s1.mode, 'focus');
  assert.ok(only.has(s1.question.id));
  const q = s1.question;
  submit(music, state, { questionId: q.id, response: q.kind === 'choice' ? q.answer : q.accept[0], confidence: 'high', mode: 'focus' }, T0);
  const s2 = next(music, state, T0 + MINUTE, mulberry32(2), { only });
  assert.ok(only.has(s2.question.id));
  assert.notEqual(s2.question.id, q.id);
  // Answer the second, then both are recent repeats: still offered, flagged as practice only.
  submit(music, state, { questionId: s2.question.id, response: 'zzz', confidence: 'low', mode: 'focus' }, T0 + MINUTE);
  const s3 = next(music, state, T0 + 2 * MINUTE, mulberry32(3), { only });
  assert.ok(s3.question);
  assert.match(s3.reason, /Practice only/);
  assert.equal(next(music, state, T0, mulberry32(3), { only: new Set() }).done, true);
});

test('a test records answers as evidence only when finished, with an analysis', () => {
  const state = createState(music, T0);
  const t = buildTest(music, state, { count: 6 }, mulberry32(5), T0);
  assert.equal(t.questionIds.length, 6);
  assert.equal(new Set(t.questionIds).size, 6);
  const skillsCovered = new Set(t.questionIds.map((id) => music.questions.find((q) => q.id === id).skills[0]));
  assert.equal(skillsCovered.size, 2, 'round-robin covers both skills');
  t.questionIds.forEach((id, i) => {
    const q = music.questions.find((x) => x.id === id);
    if (i < 4) t.answers[id] = { response: q.kind === 'choice' ? q.answer : q.accept[0], confidence: 'high', ms: 20_000 };
  });
  t.answers[t.questionIds[4]] = { response: 'zzz', confidence: 'high', ms: 40_000 };
  assert.equal(state.history.length, 0, 'nothing is recorded before finishing');
  const r = finishTest(music, state, t, T0 + 10 * MINUTE);
  assert.equal(r.total, 6);
  assert.equal(r.answered, 5);
  assert.equal(r.correct, 4);
  assert.equal(r.confidentWrong, 1);
  assert.equal(r.avgMs, 24_000);
  assert.equal(state.history.length, 5);
  assert.ok(state.history.every((h) => h.mode === 'test'));
  assert.equal(state.pending, null);
  assert.ok(t.finishedAt);
});

test('test filters by difficulty and time limits are detected', () => {
  const state = createState(music, T0);
  const t = buildTest(music, state, { count: 10, difficulty: 3, minutes: 1 }, mulberry32(1), T0);
  assert.ok(t.questionIds.every((id) => music.questions.find((q) => q.id === id).difficulty === 3));
  assert.equal(timeUp(t), false);
  t.elapsedMs = 61_000;
  assert.equal(timeUp(t), true);
});

test('revision cards are generated for any pack and track status', () => {
  const cards = buildCards(music);
  assert.equal(cards.length, music.skills.length + music.misconceptions.length);
  assert.ok(cards.every((c) => c.front && c.back.length));
  const state = createState(music, T0);
  assert.equal(cardStatus(state, cards[0].id), 'unseen');
  setCardStatus(state, cards[0].id, 'revise');
  assert.equal(cardStatus(state, cards[0].id), 'revise');
  const authored = { ...music, cards: [{ id: 'c1', skill: 'note-values', front: 'Whole note', back: '4 beats' }] };
  assert.deepEqual(validatePack(authored).errors, []);
  assert.equal(buildCards(authored)[0].back[0], '4 beats');
  assert.ok(validatePack({ ...music, cards: [{ id: 'c1', skill: 'nope', front: 'x', back: 'y' }] }).errors.length);
});

test('stats, due work and activity come from local history', () => {
  const state = createState(music, T0);
  submit(music, state, { questionId: 'nv-1', response: 'b', confidence: 'high', ms: 10_000 }, T0);
  submit(music, state, { questionId: 'nv-2', response: 'b', confidence: 'high', ms: 30_000 }, T0 + MINUTE);
  const st = packStats(music, state);
  assert.equal(st.answers, 2);
  assert.equal(st.accuracy, 0.5);
  assert.equal(st.avgMs, 20_000);
  assert.equal(dueSummary(music, state, T0 + 2 * DAY).reviews, 2);
  assert.equal(dueSummary(music, state, T0 + MINUTE).reviews, 0);
  const days = activityByDay([state]);
  assert.equal([...days.values()].reduce((a, v) => a + v.n, 0), 2);
  const weeks = weeklyTotals([state], T0 + DAY, 2);
  assert.equal(weeks[0].n, 2);
  assert.equal(weeks[1].n, 0);
});

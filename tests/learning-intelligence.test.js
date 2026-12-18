// Learning intelligence: Learning DNA, dependency map, calibration over time,
// adaptive selection, mastery lapses, recommendations and activity results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createState, ensureState, next, submit, skillStatus,
  learningProfile, learningAnalytics, mistakePatterns, needsRepeatedPractice, retentionEstimate,
  buildDependencyMap, missingPrerequisites, revisionBeforeAdvancing,
  calibrationProfile, recommendations, recordActivityResult,
} from '../src/engine/index.js';
import { classifyHistory } from '../src/engine/learningDNA.js';
import { skillWeakness, openMisconceptions } from '../src/engine/adaptiveSelector.js';
import { DAY, MINUTE } from '../src/engine/reviewScheduler.js';
import { mulberry32 } from '../src/engine/simulate.js';

const load = (u) => JSON.parse(readFileSync(new URL(u, import.meta.url)));
const music = load('./fixtures/music-pack.json');
const fractions = load('../public/packs/math-fractions.json');
const PACKS = ['math-fractions', 'science-ecosystems', 'reading-evidence', 'history-sources', 'spanish-basics'].map((id) => load(`../public/packs/${id}.json`));
const T0 = Date.UTC(2026, 0, 5, 9);

const right = (q) => (q.kind === 'choice' ? q.answer : q.accept[0]);
const wrong = (q) => (q.kind === 'choice' ? q.choices.find((c) => c.id !== q.answer).id : 'zzz-wrong');
const misChoice = (q, id) => q.choices?.find((c) => c.misconception === id)?.id;
const all = (pack) => [...pack.questions, ...pack.transferQuestions];

/** Run the real loop with a learner who answers correctly with probability `skill`. */
function simulate(pack, { steps = 200, skill = 1, confidence = 'high', seed = 7 } = {}) {
  const state = createState(pack, T0);
  const rng = mulberry32(seed);
  let now = T0;
  for (let i = 0; i < steps; i++) {
    const step = next(pack, state, now, rng);
    if (step.done) {
      if (!step.nextDueAt) break;
      now = step.nextDueAt + MINUTE;
      continue;
    }
    const ok = rng() < skill;
    submit(pack, state, { questionId: step.question.id, response: ok ? right(step.question) : wrong(step.question), confidence, mode: step.mode }, now);
    now += MINUTE;
  }
  return { state, now };
}

// ---- Learning DNA --------------------------------------------------------

test('a new learner has an empty profile with no patterns and no labels', () => {
  for (const pack of [music, ...PACKS]) {
    const state = createState(pack, T0);
    const prof = learningProfile(pack, state, T0);
    assert.equal(prof.evidence.answers, 0);
    assert.deepEqual(prof.patterns, []);
    assert.deepEqual(prof.mistakes, []);
    assert.deepEqual(prof.needsPractice, []);
    assert.equal(prof.calibration.pattern, 'not-enough-evidence');
    assert.equal(prof.growth.change, null);
    assert.equal(prof.skills.length, pack.skills.length);
    for (const s of prof.skills) assert.equal(s.understanding.accuracy, null);
  }
});

test('a single mistake is recorded but never turned into a pattern', () => {
  const state = createState(fractions, T0);
  const q = fractions.questions.find((x) => misChoice(x, 'bigger-denominator-bigger'));
  submit(fractions, state, { questionId: q.id, response: misChoice(q, 'bigger-denominator-bigger'), confidence: 'high' }, T0);
  const prof = learningProfile(fractions, state, T0 + MINUTE);
  assert.equal(prof.mistakes.length, 1);
  assert.equal(prof.mistakes[0].recurring, false);
  assert.equal(prof.mistakes[0].status, 'active');
  assert.deepEqual(prof.patterns, [], 'one answer is not enough evidence for any pattern');
});

test('recurring mistakes are tracked, then marked improving and resolved by later correct answers', () => {
  const state = createState(fractions, T0);
  const id = 'bigger-denominator-bigger';
  const qs = fractions.questions.filter((x) => misChoice(x, id));
  assert.ok(qs.length >= 3);
  let now = T0;
  for (const q of qs.slice(0, 2)) { submit(fractions, state, { questionId: q.id, response: misChoice(q, id), confidence: 'high' }, now); now += MINUTE; }
  let m = mistakePatterns(fractions, state, now).find((x) => x.id === id);
  assert.equal(m.count, 2);
  assert.equal(m.recurring, true);
  assert.equal(m.status, 'active');
  assert.ok(needsRepeatedPractice(fractions, state, now).some((r) => r.skill === 'fraction-meaning'));

  for (const q of qs.slice(2, 4)) { submit(fractions, state, { questionId: q.id, response: right(q), confidence: 'medium' }, now); now += MINUTE; }
  m = mistakePatterns(fractions, state, now).find((x) => x.id === id);
  assert.equal(m.status, qs.length >= 4 ? 'improving' : 'active');

  // A correct answer on a question testing it, a day or more later, resolves it.
  now += 2 * DAY;
  const later = qs.find((q) => (state.items[q.id]?.due ?? 0) <= now && !qs.slice(2, 4).includes(q)) ?? qs[0];
  submit(fractions, state, { questionId: later.id, response: right(later), confidence: 'high' }, now);
  m = mistakePatterns(fractions, state, now).find((x) => x.id === id);
  if (m.correctSince >= 3) assert.equal(m.status, 'resolved');
});

test('recall and application are measured separately from practice', () => {
  const state = createState(music, T0);
  const nv = music.questions.filter((q) => q.skills.includes('note-values'));
  let now = T0;
  for (const q of nv.slice(0, 3)) { submit(music, state, { questionId: q.id, response: right(q), confidence: 'high' }, now); now += MINUTE; }
  now += 2 * DAY; // a gap: the next answer on this skill is recall evidence
  submit(music, state, { questionId: nv[3].id, response: wrong(nv[3]), confidence: 'medium' }, now);
  const tq = music.transferQuestions.find((q) => q.skills.includes('note-values'));
  submit(music, state, { questionId: tq.id, response: right(tq), confidence: 'medium' }, now + MINUTE);

  const kinds = classifyHistory(music, state).map((e) => e.kind);
  assert.deepEqual(kinds, ['practice', 'practice', 'practice', 'recall', 'application']);
  const a = learningAnalytics(music, state, now).find((x) => x.id === 'note-values');
  assert.deepEqual([a.understanding.n, a.understanding.correct], [3, 3]);
  assert.deepEqual([a.recall.n, a.recall.correct], [1, 0]);
  assert.deepEqual([a.application.n, a.application.correct], [1, 1]);
  assert.equal(a.recall.enough, false, 'one recall answer is not enough to judge recall');
});

test('a recall gap is named only with enough evidence, and the pattern carries its evidence', () => {
  const state = createState(fractions, T0);
  const single = (sid) => fractions.questions.filter((x) => x.skills.length === 1 && x.skills[0] === sid);
  let now = T0;
  // Practise every skill correctly, then miss different questions after a gap.
  for (const s of fractions.skills) for (const q of single(s.id).slice(0, 3)) { submit(fractions, state, { questionId: q.id, response: right(q), confidence: 'medium' }, now); now += MINUTE; }
  now += 3 * DAY;
  for (const s of fractions.skills) {
    const q = single(s.id)[4];
    submit(fractions, state, { questionId: q.id, response: wrong(q), confidence: 'medium' }, now); now += MINUTE;
  }
  const prof = learningProfile(fractions, state, now);
  assert.equal(prof.overall.recall.n, fractions.skills.length, JSON.stringify(prof.overall));
  const gap = prof.patterns.find((p) => p.key === 'recall-gap');
  assert.ok(gap, JSON.stringify(prof.overall));
  assert.ok(gap.evidence >= 3 && gap.windowDays === 30 && gap.strength !== 'not-enough-evidence');
});

test('patterns follow the learner: old evidence outside the window does not keep a label', () => {
  const state = createState(music, T0);
  let now = T0;
  for (let i = 0; i < 10; i++) {
    const q = music.questions[i % music.questions.length];
    state.history.push({ at: now, questionId: q.id, correct: false, confidence: 'high', mode: 'practice', misconception: null, repeat: false });
    now += MINUTE;
  }
  assert.equal(calibrationProfile(state.history, { now }).pattern, 'overconfident');
  assert.equal(calibrationProfile(state.history, { now: now + 60 * DAY }).pattern, 'not-enough-evidence');
  assert.equal(learningProfile(music, state, now + 60 * DAY).patterns.some((p) => p.key === 'overconfident'), false);
});

test('growth reports improvement week on week', () => {
  const state = createState(fractions, T0);
  const qs = fractions.questions;
  for (let i = 0; i < 8; i++) state.history.push({ at: T0 + i * MINUTE, questionId: qs[i].id, correct: i < 2, confidence: 'medium', mode: 'practice', repeat: false });
  for (let i = 0; i < 8; i++) state.history.push({ at: T0 + 8 * DAY + i * MINUTE, questionId: qs[i + 8].id, correct: i < 7, confidence: 'medium', mode: 'practice', repeat: false });
  const prof = learningProfile(fractions, state, T0 + 9 * DAY);
  assert.equal(prof.growth.change, 'improving');
  assert.ok(prof.growth.latest > prof.growth.first);
  assert.ok(prof.patterns.some((p) => p.key === 'improving'));
});

test('history from an older pack version (unknown questions) is skipped safely', () => {
  const state = createState(music, T0);
  state.history.push({ at: T0, questionId: 'removed-question', correct: false, confidence: 'high', mode: 'practice', misconception: 'gone', repeat: false });
  state.misconceptionCounts.gone = 3;
  const prof = learningProfile(music, state, T0);
  assert.equal(prof.evidence.answers, 0);
  assert.deepEqual(prof.mistakes, []);
});

test('retention fades with time since the last correct answer', () => {
  const { state, now } = simulate(music, { steps: 400 });
  for (const s of music.skills) assert.equal(skillStatus(state.skills[s.id]).status, 'durable');
  const fresh = retentionEstimate(music, state, 'note-values', now);
  const old = retentionEstimate(music, state, 'note-values', now + 120 * DAY);
  assert.ok(fresh.strength > old.strength);
  assert.equal(old.fading, true);
  assert.equal(retentionEstimate(music, createState(music, T0), 'note-values', T0).strength, null);
});

// ---- Knowledge dependency map -------------------------------------------

test('every pack becomes a map of nodes and prerequisite edges with a valid order', () => {
  for (const pack of [music, ...PACKS]) {
    const map = buildDependencyMap(pack, createState(pack, T0));
    assert.equal(map.nodes.length, pack.skills.length);
    const edgeCount = pack.prerequisites.reduce((n, p) => n + p.requires.length, 0);
    assert.equal(map.edges.length, edgeCount, pack.id);
    const pos = new Map(map.order.map((id, i) => [id, i]));
    for (const e of map.edges) assert.ok(pos.get(e.from) < pos.get(e.to), `${pack.id}: ${e.from} before ${e.to}`);
    for (const n of map.nodes) if (!n.requires.length) assert.equal(n.depth, 0);
  }
});

test('missing prerequisites are found at any distance, foundations first', () => {
  const state = createState(fractions, T0);
  const miss = missingPrerequisites(fractions, state, 'add-subtract-unlike');
  assert.deepEqual(miss.map((m) => m.id), ['fraction-meaning', 'equivalent-fractions', 'common-denominator']);
  assert.deepEqual(miss.map((m) => m.distance), [3, 2, 1]);
  state.skills['fraction-meaning'].p = 0.9;
  assert.deepEqual(missingPrerequisites(fractions, state, 'add-subtract-unlike').map((m) => m.id), ['equivalent-fractions', 'common-denominator']);
  assert.deepEqual(missingPrerequisites(fractions, state, 'fraction-meaning'), []);
  assert.deepEqual(missingPrerequisites(fractions, state, 'no-such-skill'), []);
});

test('revision before advancing names the weak prerequisite of a struggling skill', () => {
  const state = createState(fractions, T0);
  for (const id of ['fraction-meaning', 'equivalent-fractions']) state.skills[id].p = 0.9;
  Object.assign(state.skills['common-denominator'], { p: 0.3, attempts: 0 });
  Object.assign(state.skills['add-subtract-unlike'], { p: 0.2, attempts: 5 });
  // add-subtract-unlike is locked by a weak common-denominator, so revise that first.
  const rev = revisionBeforeAdvancing(fractions, state);
  assert.equal(rev[0].skill, 'common-denominator');
  assert.deepEqual(rev[0].blocks, ['add-subtract-unlike']);
  assert.match(rev[0].reason, /builds on it/);
  // Locked skills are normal for a learner who has not started: nothing to revise.
  assert.deepEqual(revisionBeforeAdvancing(fractions, createState(fractions, T0)), []);
});

test('the map tolerates a pack with a prerequisite cycle without looping', () => {
  const bad = structuredClone(music);
  bad.prerequisites.push({ skill: 'note-values', requires: ['bar-math'] });
  const map = buildDependencyMap(bad, createState(bad, T0));
  assert.equal(map.nodes.length, 2);
  assert.ok(Array.isArray(missingPrerequisites(bad, createState(bad, T0), 'bar-math')));
});

// ---- Confidence calibration over time -----------------------------------

test('calibration separates overconfidence from underconfidence', () => {
  const mk = (n, correct, confidence, t = T0) => Array.from({ length: n }, (_, i) => ({ at: t + i * MINUTE, correct, confidence }));
  const over = calibrationProfile([...mk(8, false, 'high'), ...mk(2, true, 'high')], { now: T0 + DAY });
  assert.equal(over.pattern, 'overconfident');
  assert.ok(Math.abs(over.overconfidenceRate - 0.8) < 1e-9);
  const under = calibrationProfile(mk(10, true, 'low'), { now: T0 + DAY });
  assert.equal(under.pattern, 'underconfident');
  assert.equal(under.underconfidenceRate, 1);
  const good = calibrationProfile([...mk(9, true, 'high'), ...mk(1, false, 'high'), ...mk(4, false, 'low'), ...mk(2, true, 'low')], { now: T0 + DAY });
  assert.equal(good.pattern, 'calibrated');
  assert.equal(calibrationProfile(mk(3, false, 'high'), { now: T0 }).pattern, 'not-enough-evidence');
  assert.equal(calibrationProfile([], { now: T0 }).n, 0);
});

test('calibration change over time is tracked week by week', () => {
  const week1 = Array.from({ length: 6 }, (_, i) => ({ at: T0 + i * MINUTE, correct: false, confidence: 'high' }));
  const week3 = Array.from({ length: 6 }, (_, i) => ({ at: T0 + 15 * DAY + i * MINUTE, correct: i < 5, confidence: 'high' }));
  const prof = calibrationProfile([...week1, ...week3], { now: T0 + 16 * DAY, windowDays: 60 });
  assert.equal(prof.trend.length, 2);
  assert.equal(prof.change, 'improving');
});

// ---- Adaptive selection --------------------------------------------------

test('a check question after a corrective activity tests the same misconception', () => {
  const rngs = [1, 2, 3, 4, 5, 6, 7, 8];
  for (const seed of rngs) {
    const state = createState(fractions, T0);
    const id = 'bigger-denominator-bigger';
    const q = fractions.questions.find((x) => misChoice(x, id));
    submit(fractions, state, { questionId: q.id, response: misChoice(q, id), confidence: 'high' }, T0);
    const step = next(fractions, state, T0 + MINUTE, mulberry32(seed));
    assert.equal(step.mode, 'check');
    const tests = (step.question.choices ?? []).map((c) => c.misconception).concat((step.question.errorPatterns ?? []).map((e) => e.misconception));
    assert.ok(tests.includes(id), `seed ${seed}: ${step.question.id} should test ${id}`);
  }
});

test('weak skills rank above stronger ones, with misconceptions and lapses counted', () => {
  const state = createState(fractions, T0);
  state.skills['fraction-meaning'].p = 0.5;
  state.skills['equivalent-fractions'].p = 0.5;
  assert.equal(skillWeakness(fractions, state, 'fraction-meaning'), skillWeakness(fractions, state, 'equivalent-fractions'));
  state.misconceptionCounts['bigger-denominator-bigger'] = 2;
  assert.ok(openMisconceptions(state).has('bigger-denominator-bigger'));
  assert.ok(skillWeakness(fractions, state, 'fraction-meaning') > skillWeakness(fractions, state, 'equivalent-fractions'));
  state.resolvedMisconceptions['bigger-denominator-bigger'] = 2;
  assert.equal(openMisconceptions(state).size, 0);
});

test('questions already answered correctly twice are not picked while fresh ones remain', () => {
  const state = createState(music, T0);
  const [a, b] = music.questions.filter((q) => q.skills.includes('note-values'));
  state.items[a.id] = { box: 2, due: T0 - 1, lastAt: T0 - DAY, attempts: 2, correctCount: 2, lastCorrect: true };
  state.skills['note-values'].attempts = 1; // in progress
  for (let seed = 1; seed <= 10; seed++) {
    state.lastQuestionId = null;
    const step = next(music, { ...state, items: { ...state.items } }, T0, mulberry32(seed));
    if (step.mode === 'practice') assert.notEqual(step.question.id, a.id);
  }
  assert.ok(b);
});

test('the improved selector still takes every pack to durable mastery and struggling learners still get practice', () => {
  for (const pack of [music, fractions]) {
    const { state } = simulate(pack, { steps: 600 });
    for (const s of pack.skills) assert.equal(skillStatus(state.skills[s.id]).status, 'durable', `${pack.id}/${s.id}`);
  }
  const { state } = simulate(fractions, { steps: 150, skill: 0.5, seed: 11 });
  assert.ok(state.history.length >= 100);
  assert.ok(state.skills['fraction-meaning'].attempts > 0);
});

// ---- Mastery lapses -----------------------------------------------------

test('forgetting a durable skill after a gap means recall must be shown again', () => {
  const { state, now } = simulate(music, { steps: 400 });
  const s = state.skills['note-values'];
  assert.equal(skillStatus(s).status, 'durable');
  const later = now + 30 * DAY;
  const q = music.questions.find((x) => x.skills[0] === 'note-values' && state.items[x.id].due <= later);
  const fb = submit(music, state, { questionId: q.id, response: wrong(q), confidence: 'high' }, later);
  assert.ok(fb.events.some((e) => e.type === 'lapse' && e.skill === 'note-values'));
  assert.equal(s.lapses, 1);
  assert.notEqual(skillStatus(s).status, 'durable');
  assert.equal(s.recall.passed, false);
  assert.ok(learningProfile(music, state, later).needsPractice.some((r) => r.skill === 'note-values'));
});

test('a wrong answer the same day on a durable skill is not a lapse', () => {
  const { state, now } = simulate(music, { steps: 400 });
  const s = state.skills['bar-math'];
  s.lastAt = now - MINUTE;
  const q = music.questions.find((x) => x.skills[0] === 'bar-math');
  state.items[q.id].due = now - 1;
  submit(music, state, { questionId: q.id, response: wrong(q), confidence: 'medium' }, now);
  assert.equal(s.lapses, 0);
});

test('state saved before this version gains the new fields', () => {
  const state = createState(music, T0);
  for (const s of Object.values(state.skills)) { delete s.lastAt; delete s.lapses; }
  const q = music.questions[0];
  submit(music, state, { questionId: q.id, response: right(q), confidence: 'high' }, T0);
  assert.equal(state.skills[q.skills[0]].lastAt, T0);
  assert.equal(learningProfile(music, ensureState(music, state), T0).skills[0].lapses, 0);
});

// ---- Recommendations ----------------------------------------------------

test('recommendations put prerequisites and recurring mistakes before new work', () => {
  const state = createState(fractions, T0);
  for (const id of ['fraction-meaning', 'equivalent-fractions']) state.skills[id].p = 0.9;
  Object.assign(state.skills['add-subtract-unlike'], { p: 0.2, attempts: 5 });
  const id = 'bigger-denominator-bigger';
  const qs = fractions.questions.filter((x) => misChoice(x, id));
  submit(fractions, state, { questionId: qs[0].id, response: misChoice(qs[0], id), confidence: 'high' }, T0);
  submit(fractions, state, { questionId: qs[1].id, response: misChoice(qs[1], id), confidence: 'high' }, T0 + MINUTE);
  const recs = recommendations(fractions, state, T0 + 2 * MINUTE);
  const kinds = recs.map((r) => r.kind);
  assert.equal(kinds[0], 'revise-prerequisite');
  assert.ok(kinds.includes('fix-misconception'));
  const fix = recs.find((r) => r.kind === 'fix-misconception');
  assert.equal(fix.misconception, id);
  assert.ok(fractions.interventions.some((i) => i.id === fix.intervention));
  for (const r of recs) assert.ok(r.reason && r.minutes > 0 && r.skillName);
});

test('recommendations fit the time available and start a new learner at the foundation', () => {
  const state = createState(fractions, T0);
  const recs = recommendations(fractions, state, T0);
  assert.equal(recs[0].kind, 'continue');
  assert.equal(recs[0].skill, 'fraction-meaning');
  const { state: busy, now } = simulate(fractions, { steps: 80, skill: 0.6, seed: 5 });
  const all3 = recommendations(fractions, busy, now + 3 * DAY, { limit: 10 });
  const short = recommendations(fractions, busy, now + 3 * DAY, { limit: 10, minutes: 5 });
  assert.ok(short.length >= 1 && short.length <= all3.length);
  assert.ok(short.slice(1).reduce((m, r) => m + r.minutes, short[0].minutes) <= Math.max(5, short[0].minutes));
});

test('every pack gives recommendations for a fresh learner and after random practice', () => {
  for (const pack of PACKS) {
    assert.ok(recommendations(pack, createState(pack, T0), T0).length >= 1, pack.id);
    const { state, now } = simulate(pack, { steps: 60, skill: 0.6, seed: 3 });
    const recs = recommendations(pack, state, now + 2 * DAY);
    assert.ok(Array.isArray(recs));
    for (const r of recs) assert.ok(pack.skills.some((s) => s.id === r.skill), `${pack.id}: ${r.skill}`);
    assert.ok(learningProfile(pack, state, now).evidence.answers > 0);
  }
});

// ---- Activity results -----------------------------------------------------

test('activity results nudge the estimate gently and never count as mastery evidence', () => {
  const state = createState(music, T0);
  const s = state.skills['note-values'];
  const r = recordActivityResult(music, state, { activityId: 'rhythm-builder', skill: 'note-values', score: 0.9 }, T0);
  assert.equal(r.correct, true);
  assert.ok(r.after > r.before && r.after - r.before < 0.2);
  assert.equal(s.attempts, 0);
  assert.deepEqual(s.distinctCorrect, []);
  assert.equal(state.activities.length, 1);
  const down = recordActivityResult(music, state, { activityId: 'rhythm-builder', skill: 'note-values', correct: false }, T0 + MINUTE);
  assert.ok(down.after < down.before);
  assert.equal(learningAnalytics(music, state, T0).find((a) => a.id === 'note-values').activities.n, 2);
  for (let p = 0.01; p < 1; p += 0.01) {
    const st = createState(music, T0);
    st.skills['bar-math'].p = p;
    const up = recordActivityResult(music, st, { activityId: 'a', skill: 'bar-math', correct: true }, T0);
    st.skills['bar-math'].p = p;
    const dn = recordActivityResult(music, st, { activityId: 'a', skill: 'bar-math', correct: false }, T0);
    assert.ok(up.after - up.before <= 0.12 && dn.before - dn.after <= 0.16, `p=${p}`);
  }
  assert.throws(() => recordActivityResult(music, state, { activityId: 'x', skill: 'nope', correct: true }), /Unknown skill/);
  assert.throws(() => recordActivityResult(music, state, { activityId: 'x', skill: 'note-values' }), /correct/);
  assert.throws(() => recordActivityResult(music, state, { skill: 'note-values', correct: true }), /activityId/);
});

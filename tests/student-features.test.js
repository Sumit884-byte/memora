// Student and teacher features (Memora V2, learning experience):
// explain my mistake, study planner, interactive activities, dashboard data,
// Teacher Insights 2.0 and the privacy of the summaries they read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, next, submit, summarizeForTeacher, skillStatus } from '../src/engine/index.js';
import { aggregate, classTrends, currentSummaries, attentionTopics, weekOf, MIN_GROUP_SIZE } from '../src/engine/insights.js';
import { syntheticClassHistory, mulberry32 } from '../src/engine/simulate.js';
import { questionMisconceptions } from '../src/engine/boosters.js';
import { DAY, MINUTE } from '../src/engine/reviewScheduler.js';
import { explainMistake, similarQuestions, answerText } from '../src/features/explainMistake.js';
import { studyPlan, focusIds } from '../src/features/studyPlan.js';
import {
  activitiesFor, makeChallenge, checkChallenge, activityStats, addFractions, compareFractions, energyLevels, populationRun, ACTIVITIES,
} from '../src/features/interactive.js';
import { overallProgress, upcomingRevision, streak, achievements } from '../src/features/dashboard.js';
import { recordActivityResult } from '../src/engine/activities.js';

const load = (u) => JSON.parse(readFileSync(new URL(u, import.meta.url)));
const music = load('./fixtures/music-pack.json');
const fractions = load('../public/packs/math-fractions.json');
const science = load('../public/packs/science-ecosystems.json');
const PACKS = ['math-fractions', 'science-ecosystems', 'reading-evidence', 'history-sources', 'spanish-basics'].map((id) => load(`../public/packs/${id}.json`));
const T0 = Date.UTC(2026, 0, 5, 9);
const right = (q) => (q.kind === 'choice' ? q.answer : q.accept[0]);
const wrong = (q) => (q.kind === 'choice' ? q.choices.find((c) => c.id !== q.answer).id : 'zzz-wrong');

function simulate(pack, { steps = 120, skill = 0.6, seed = 3, start = T0 } = {}) {
  const state = createState(pack, start);
  const rng = mulberry32(seed);
  let now = start;
  for (let i = 0; i < steps; i++) {
    const step = next(pack, state, now, rng);
    if (step.done) {
      if (!step.nextDueAt) break;
      now = Math.max(now, step.nextDueAt) + MINUTE;
      continue;
    }
    const ok = rng() < skill;
    submit(pack, state, { questionId: step.question.id, response: ok ? right(step.question) : wrong(step.question), confidence: 'medium', mode: step.mode }, now);
    now += 3 * MINUTE;
  }
  return { state, now };
}

// ---- Explain my mistake ---------------------------------------------------

test('explain my mistake names the misconception, its history, simpler steps and similar questions', () => {
  const state = createState(fractions, T0);
  // A question with a misconception choice on an unlocked (foundation) skill.
  const q = fractions.questions.find((x) => x.kind === 'choice' && x.skills.includes('fraction-meaning') && x.choices.some((c) => c.misconception));
  const choice = q.choices.find((c) => c.misconception);
  const fb = { ...submit(fractions, state, { questionId: q.id, response: choice.id, confidence: 'high', mode: 'practice' }, T0), response: choice.id };
  const ex = explainMistake(fractions, state, fb, T0);
  assert.equal(ex.kind, 'misconception');
  const m = fractions.misconceptions.find((x) => x.id === choice.misconception);
  assert.equal(ex.label, m.label);
  assert.equal(ex.why, m.description);
  assert.equal(ex.yourAnswer, choice.text);
  assert.equal(ex.correctAnswer, q.choices.find((c) => c.id === q.answer).text);
  assert.equal(ex.history.count, 1);
  assert.equal(ex.history.recurring, false);
  assert.ok(ex.simpler.length >= 1 && ex.simpler.length <= 3);
  assert.ok(!ex.similar.includes(q.id), 'the same question is not offered again');
  for (const id of ex.similar) {
    const sq = fractions.questions.find((x) => x.id === id);
    assert.ok(sq, 'similar questions come from the pack');
  }
  // The first similar questions test the same misconception, when the pack has them.
  const testsSame = fractions.questions.filter((x) => x.id !== q.id && questionMisconceptions(x).includes(m.id) && x.skills.every((s) => s === 'fraction-meaning'));
  if (testsSame.length) assert.ok(questionMisconceptions(fractions.questions.find((x) => x.id === ex.similar[0])).includes(m.id));
  assert.equal(ex.check, Boolean(state.pending));
});

test('explain my mistake is null for a correct answer and general when no pattern matched', () => {
  const state = createState(fractions, T0);
  const q = fractions.questions.find((x) => x.kind === 'short' && x.skills.includes('fraction-meaning')) ?? fractions.questions.find((x) => x.kind !== 'choice');
  const ok = { ...submit(fractions, state, { questionId: q.id, response: right(q), confidence: 'high', mode: 'practice' }, T0), response: right(q) };
  assert.equal(explainMistake(fractions, state, ok, T0), null);
  const res = submit(fractions, state, { questionId: q.id, response: 'qqq-nothing', confidence: 'low', mode: 'practice' }, T0 + MINUTE);
  const ex = explainMistake(fractions, state, { ...res, response: 'qqq-nothing' }, T0 + MINUTE);
  assert.ok(['general', 'prerequisite'].includes(ex.kind));
  assert.equal(ex.yourAnswer, 'qqq-nothing');
  assert.ok(ex.why.length > 0);
});

test('a repeated misconception is reported as recurring', () => {
  const state = createState(fractions, T0);
  const qs = fractions.questions.filter((x) => x.kind === 'choice' && x.skills.includes('fraction-meaning') && x.choices.some((c) => c.misconception === 'bigger-denominator-bigger'));
  assert.ok(qs.length >= 2, 'fixture has two questions for the misconception');
  let fb;
  qs.slice(0, 2).forEach((q, i) => {
    const r = q.choices.find((c) => c.misconception === 'bigger-denominator-bigger').id;
    fb = { ...submit(fractions, state, { questionId: q.id, response: r, confidence: 'high', mode: 'practice' }, T0 + i * MINUTE), response: r };
  });
  const ex = explainMistake(fractions, state, fb, T0 + 2 * MINUTE);
  assert.equal(ex.history.count, 2);
  assert.equal(ex.history.recurring, true);
});

test('explain my mistake works for every shipped pack and the generic fixture', () => {
  for (const pack of [music, ...PACKS]) {
    const state = createState(pack, T0);
    for (const q of pack.questions.slice(0, 12)) {
      const res = submit(pack, state, { questionId: q.id, response: wrong(q), confidence: 'medium', mode: 'practice' }, T0);
      const ex = explainMistake(pack, state, { ...res, response: wrong(q) }, T0);
      assert.ok(ex, `${pack.id}/${q.id}`);
      assert.equal(typeof ex.why, 'string');
      assert.ok(Array.isArray(ex.similar));
      assert.equal(ex.yourAnswer, answerText(q, wrong(q)));
    }
  }
});

test('similar questions are unlocked only', () => {
  const state = createState(fractions, T0);
  const q = fractions.questions.find((x) => x.skills.includes('add-subtract-unlike'));
  const ids = similarQuestions(fractions, state, q, null, 50);
  // add-subtract-unlike is locked for a new learner, so nothing that needs it is offered.
  for (const id of ids) {
    const sq = fractions.questions.find((x) => x.id === id);
    assert.ok(!sq.skills.includes('add-subtract-unlike'));
  }
});

// ---- Study planner ----------------------------------------------------------

test('a new learner gets a plan for the subject they have open', () => {
  const entries = PACKS.map((pack) => ({ pack, state: createState(pack, T0) }));
  const plan = studyPlan(entries, T0, { minutes: 20, currentPackId: 'science-ecosystems' });
  assert.equal(plan.started, false);
  assert.ok(plan.items.length >= 1);
  assert.ok(plan.items.every((i) => i.packId === 'science-ecosystems'));
  assert.ok(plan.items.every((i) => i.kind === 'continue'));
});

test('the plan fits the time available, keeps at least one item, and covers started subjects', () => {
  const a = simulate(fractions, { seed: 1 });
  const b = simulate(science, { seed: 2 });
  const now = Math.max(a.now, b.now) + 2 * DAY;
  const entries = [{ pack: fractions, state: a.state }, { pack: science, state: b.state }, { pack: PACKS[2], state: null }];
  for (const minutes of [1, 10, 20, 45]) {
    const plan = studyPlan(entries, now, { minutes });
    assert.ok(plan.items.length >= 1);
    if (plan.items.length > 1) assert.ok(plan.planned <= minutes, `${plan.planned} <= ${minutes}`);
    assert.ok(plan.items.every((i) => i.packId !== PACKS[2].id), 'unstarted subjects are not planned when others are in progress');
  }
  const big = studyPlan(entries, now, { minutes: 60 });
  assert.deepEqual(new Set(big.items.map((i) => i.packId)), new Set([fractions.id, science.id]));
  const small = studyPlan(entries, now, { minutes: 10 });
  assert.ok(big.items.length >= small.items.length);
});

test('the plan puts due review and recall before new learning, and recalculates as work is done', () => {
  const { state, now } = simulate(fractions, { seed: 5, skill: 0.8 });
  const later = now + 3 * DAY;
  const plan = studyPlan([{ pack: fractions, state }], later, { minutes: 60 });
  const ranks = plan.items.map((i) => ['revise-prerequisite', 'fix-misconception', 'recall-check', 'review', 'strengthen', 'transfer', 'continue'].indexOf(i.kind));
  assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y), 'urgent kinds first');
  assert.ok(plan.items.some((i) => i.kind === 'review' || i.kind === 'recall-check'), 'three days later, something is due');
  // Doing the work changes the plan.
  const before = JSON.stringify(plan.items.map((i) => [i.kind, i.skill]));
  let t = later;
  for (let i = 0; i < 30; i++) {
    const step = next(fractions, state, t);
    if (step.done) break;
    submit(fractions, state, { questionId: step.question.id, response: right(step.question), confidence: 'high', mode: step.mode }, t);
    t += MINUTE;
  }
  const after = JSON.stringify(studyPlan([{ pack: fractions, state }], t, { minutes: 60 }).items.map((i) => [i.kind, i.skill]));
  assert.notEqual(after, before);
});

test('plan items point at questions that exist and are unlocked', () => {
  const { state, now } = simulate(fractions, { seed: 9 });
  const plan = studyPlan([{ pack: fractions, state }], now + DAY, { minutes: 60 });
  const ids = new Set(fractions.questions.map((q) => q.id));
  for (const it of plan.items) {
    if (it.kind === 'recall-check' || it.kind === 'transfer') assert.equal(it.focus, null);
    for (const id of it.focus ?? []) assert.ok(ids.has(id));
    if (it.kind === 'fix-misconception' && it.focus) {
      for (const id of it.focus) assert.ok(questionMisconceptions(fractions.questions.find((q) => q.id === id)).includes(it.misconception));
    }
  }
  assert.equal(focusIds(fractions, state, { kind: 'transfer', skill: 'fraction-meaning' }, now), null);
});

// ---- Interactive activities ---------------------------------------------------

test('activities attach by skill id: maths and science packs get theirs, others none', () => {
  assert.deepEqual(activitiesFor(fractions).map((a) => a.id), ['fraction-strips', 'fraction-adder']);
  assert.deepEqual(activitiesFor(science).map((a) => a.id), ['energy-pyramid', 'population']);
  for (const id of ['reading-evidence', 'history-sources', 'spanish-basics']) assert.deepEqual(activitiesFor(PACKS.find((p) => p.id === id)), []);
  assert.deepEqual(activitiesFor(music), []);
  // A pack with only some of the skills gets the activity limited to those skills.
  const partial = { ...fractions, skills: fractions.skills.filter((s) => s.id === 'equivalent-fractions') };
  const [a] = activitiesFor(partial);
  assert.deepEqual(a.skills, ['equivalent-fractions']);
  for (let i = 0; i < 20; i++) assert.equal(makeChallenge(a.id, mulberry32(i), a.skills).skill, 'equivalent-fractions');
});

test('every challenge accepts its own answer and rejects a wrong one', () => {
  for (const a of ACTIVITIES) {
    for (let seed = 1; seed <= 60; seed++) {
      const ch = makeChallenge(a.id, mulberry32(seed));
      assert.ok(a.skills.includes(ch.skill));
      assert.ok(ch.prompt.key.startsWith('ia.ch.'));
      assert.equal(checkChallenge(ch, String(ch.answer)), true, `${a.id} ${JSON.stringify(ch)}`);
      if (ch.kind === 'choice') {
        const other = ch.choices.find((c) => c.id !== ch.answer).id;
        assert.equal(checkChallenge(ch, other), false);
      } else {
        assert.equal(checkChallenge(ch, '999999'), false);
        assert.equal(checkChallenge(ch, ''), false);
        assert.equal(checkChallenge(ch, 'abc'), false);
      }
    }
  }
});

test('fraction maths is right, and sums accept any equivalent fraction', () => {
  assert.deepEqual(addFractions(1, 2, 1, 3), { num: 5, den: 6, common: 6, parts: [3, 2] });
  assert.deepEqual(addFractions(1, 4, 1, 4).num / addFractions(1, 4, 1, 4).den, 0.5);
  assert.equal(compareFractions(3, 8, 3, 4), -1);
  assert.equal(compareFractions(2, 4, 1, 2), 0);
  const ch = { kind: 'number', answer: '3/4' };
  assert.ok(checkChallenge(ch, '6/8'));
  assert.ok(checkChallenge(ch, ' 3 / 4 '));
  assert.ok(checkChallenge(ch, '0.75'));
  assert.ok(checkChallenge(ch, '0,75'));
  assert.ok(!checkChallenge(ch, '3/0'));
  assert.ok(!checkChallenge(ch, '2/5'));
});

test('energy and population models move in the taught direction', () => {
  energyLevels(10000, 0.1, 4).forEach((v, i) => assert.ok(Math.abs(v - [10000, 1000, 100, 10][i]) < 1e-9));
  const none = populationRun(0);
  const many = populationRun(8);
  // Fewer foxes: rabbits rise at first, and grass ends lower.
  assert.ok(none[4].rabbits > many[4].rabbits);
  assert.ok(none.at(-1).grass < many.at(-1).grass);
  for (const p of [...none, ...many]) assert.ok(p.grass > 0 && p.rabbits >= 0 && Number.isFinite(p.grass));
});

test('activity results reach the engine gently and are counted', () => {
  const state = createState(fractions, T0);
  const before = state.skills['equivalent-fractions'].p;
  const r = recordActivityResult(fractions, state, { activityId: 'fraction-strips', skill: 'equivalent-fractions', correct: true, confidence: 'medium' }, T0);
  assert.ok(r.after > before && r.after - before < 0.13);
  recordActivityResult(fractions, state, { activityId: 'fraction-strips', skill: 'fraction-meaning', correct: false }, T0 + 1);
  assert.deepEqual(activityStats(state, 'fraction-strips'), { attempts: 2, correct: 1, lastAt: T0 + 1 });
  assert.deepEqual(activityStats(state, 'energy-pyramid'), { attempts: 0, correct: 0, lastAt: null });
  assert.equal(state.skills['equivalent-fractions'].attempts, 0, 'activities never count as question attempts');
  assert.equal(skillStatus(state.skills['equivalent-fractions']).status, 'not-started');
});

// ---- Dashboard -------------------------------------------------------------

test('dashboard: progress, upcoming revision, streak and milestones from real use', () => {
  const fresh = createState(fractions, T0);
  assert.equal(overallProgress(fractions, fresh).share, 0);
  assert.deepEqual(upcomingRevision(fractions, fresh, T0), []);
  assert.deepEqual(streak([fresh], T0), { current: 0, best: 0 });
  assert.ok(achievements([{ pack: fractions, state: fresh }], T0).every((a) => !a.earned));

  const { state, now } = simulate(fractions, { seed: 4, skill: 0.85, steps: 200 });
  const prog = overallProgress(fractions, state);
  assert.ok(prog.share > 0 && prog.share <= 1);
  assert.equal(Object.values(prog.counts).reduce((a, b) => a + b, 0), fractions.skills.length);
  const up = upcomingRevision(fractions, state, now, 7);
  assert.ok(up.length >= 1);
  for (let i = 1; i < up.length; i++) assert.ok(up[i].at >= up[i - 1].at, 'sorted by time');
  assert.ok(up.filter((g) => g.now).length <= 1);
  for (const g of up) for (const r of g.reviews) assert.ok(r.n >= 1 && fractions.skills.some((s) => s.id === r.skill));
  const ach = Object.fromEntries(achievements([{ pack: fractions, state }], now).map((a) => [a.id, a.earned]));
  assert.equal(ach['first-step'], true);
});

test('a streak counts consecutive days, allows today to be still to come, and remembers the best', () => {
  const day = (d) => ({ at: T0 + d * DAY, correct: true });
  const st = { history: [day(0), day(1), day(2), day(4), day(5)] };
  assert.deepEqual(streak([st], T0 + 5 * DAY), { current: 2, best: 3 });
  assert.deepEqual(streak([st], T0 + 6 * DAY), { current: 2, best: 3 }, 'yesterday still counts');
  assert.deepEqual(streak([st], T0 + 8 * DAY), { current: 0, best: 3 });
});

// ---- Teacher Insights 2.0 ----------------------------------------------------

test('summaries carry fixed-misconception counts and nothing identifying', () => {
  const { state, now } = simulate(fractions, { seed: 6 });
  const sum = summarizeForTeacher(fractions, state, now);
  assert.deepEqual(Object.keys(sum).sort(), ['day', 'kind', 'misconceptions', 'packId', 'packVersion', 'resolved', 'schemaVersion', 'skills']);
  assert.match(sum.day, /^\d{4}-\d{2}-\d{2}$/);
  const text = JSON.stringify(sum);
  for (const q of fractions.questions) assert.ok(!text.includes(q.id), 'no question ids, so no answer history');
});

test('class trends: weekly shares, improvement, and small weeks withheld', () => {
  const history = syntheticClassHistory(fractions, { size: 12, weeks: 4 });
  const tr = classTrends(fractions, history);
  assert.equal(tr.weeks.length, 4);
  assert.ok(tr.weeks.every((w) => !w.withheld && w.n === 12));
  for (const w of tr.weeks) {
    assert.ok(w.secure >= 0 && w.secure <= 1 && w.durable <= w.secure);
    assert.ok(w.anyOpen >= 0 && w.anyOpen <= 1);
  }
  assert.ok(tr.latest.secure > tr.first.secure, 'practice over weeks improves the class');
  assert.equal(tr.change, 'improving');

  // A week with fewer than MIN_GROUP_SIZE summaries shows no numbers.
  const extra = history.slice(0, MIN_GROUP_SIZE - 1).map((s) => ({ ...s, day: '2026-03-02' }));
  const tr2 = classTrends(fractions, [...history, ...extra]);
  const small = tr2.weeks.find((w) => w.week === '2026-03-02');
  assert.equal(small.withheld, true);
  assert.equal(small.secure, undefined);
  assert.equal(small.misconceptions, undefined);
});

test('the current class picture uses the latest full week, not every week added up', () => {
  const history = syntheticClassHistory(fractions, { size: 10, weeks: 3 });
  const cur = currentSummaries(fractions, history);
  assert.equal(cur.length, 10);
  const latestWeek = weekOf(history.at(-1).day);
  assert.ok(cur.every((s) => weekOf(s.day) === weekOf(cur[0].day)));
  assert.ok(history.filter((s) => weekOf(s.day) === latestWeek).length >= 1);
  assert.equal(aggregate(fractions, cur).n, 10);
  // A single week is used as it is.
  const one = history.filter((s) => weekOf(s.day) === weekOf(history[0].day));
  assert.equal(currentSummaries(fractions, one), one);
});

test('attention topics are ranked, explained, and empty for a class with no trouble', () => {
  for (const pack of PACKS) {
    const a = aggregate(pack, currentSummaries(pack, syntheticClassHistory(pack, { size: 12, weeks: 2 })));
    const topics = attentionTopics(pack, a);
    assert.ok(topics.length <= 3);
    for (let i = 1; i < topics.length; i++) assert.ok(topics[i].score <= topics[i - 1].score);
    for (const tp of topics) {
      assert.ok(pack.skills.some((s) => s.id === tp.skill));
      assert.ok(tp.reasons.length >= 1);
      for (const r of tp.reasons) assert.ok(['not-secure', 'misconception', 'prerequisite'].includes(r.key) && r.n <= r.total);
    }
  }
  const allDurable = Array.from({ length: 6 }, () => ({
    kind: 'memora-summary', packId: fractions.id, day: '2026-01-05',
    skills: Object.fromEntries(fractions.skills.map((s) => [s.id, { status: 'durable', recallReady: false, prerequisiteGap: false }])),
    misconceptions: { 'add-across': 2 }, resolved: { 'add-across': 2 },
  }));
  const a = aggregate(fractions, allDurable);
  assert.equal(a.misconceptions.find((m) => m.id === 'add-across').open, 0, 'fixed misconceptions are not open');
  assert.deepEqual(attentionTopics(fractions, a), []);
  assert.deepEqual(attentionTopics(fractions, aggregate(fractions, [])), []);
});

test('older summaries without fixed counts still aggregate (treated as open)', () => {
  const old = Array.from({ length: 5 }, () => ({
    kind: 'memora-summary', schemaVersion: 1, packId: fractions.id, day: '2026-01-05',
    skills: Object.fromEntries(fractions.skills.map((s) => [s.id, { status: 'learning' }])),
    misconceptions: { 'add-across': 1 },
  }));
  const a = aggregate(fractions, old);
  const m = a.misconceptions.find((x) => x.id === 'add-across');
  assert.equal(m.learners, 5);
  assert.equal(m.open, 5);
  assert.equal(classTrends(fractions, old).weeks[0].anyOpen, 1);
});

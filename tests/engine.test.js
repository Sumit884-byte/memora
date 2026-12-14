import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, next, submit, skillStatus, summarizeForTeacher } from '../src/engine/index.js';
import { DAY, MINUTE } from '../src/engine/reviewScheduler.js';
import { mulberry32 } from '../src/engine/simulate.js';

const music = JSON.parse(readFileSync(new URL('./fixtures/music-pack.json', import.meta.url)));
const T0 = Date.UTC(2026, 0, 5, 9);

const right = (q) => (q.kind === 'choice' ? q.answer : q.accept[0]);

/** A learner who always answers correctly, returning whenever something is due. */
function perfectLearner(pack, { confidence = 'high', maxSteps = 400 } = {}) {
  const state = createState(pack, T0);
  const rng = mulberry32(7);
  let now = T0;
  const modes = [];
  for (let i = 0; i < maxSteps; i++) {
    const step = next(pack, state, now, rng);
    if (step.done) {
      if (!step.nextDueAt) break;
      now = step.nextDueAt + MINUTE;
      continue;
    }
    modes.push(step.mode);
    submit(pack, state, { questionId: step.question.id, response: right(step.question), confidence, mode: step.mode }, now);
    now += MINUTE;
  }
  return { state, modes, now };
}

test('a new subject pack runs end to end without engine changes, reaching durable mastery', () => {
  const { state, modes } = perfectLearner(music);
  for (const s of music.skills) assert.equal(skillStatus(state.skills[s.id]).status, 'durable', s.id);
  assert.ok(modes.includes('recall'));
  assert.ok(modes.includes('transfer'));
});

test('durable mastery needs a delay: nothing is durable on day one, however many answers', () => {
  const state = createState(music, T0);
  const rng = mulberry32(3);
  let now = T0;
  for (let i = 0; i < 100; i++) {
    const step = next(music, state, now, rng);
    if (step.done) break;
    submit(music, state, { questionId: step.question.id, response: right(step.question), confidence: 'high', mode: step.mode }, now);
    now += MINUTE;
  }
  for (const s of music.skills) {
    const st = skillStatus(state.skills[s.id]).status;
    assert.notEqual(st, 'durable');
    assert.notEqual(st, 'recalled');
  }
  assert.equal(skillStatus(state.skills['note-values']).status, 'practiced');
});

test('a wrong response produces a specific, explainable corrective activity and a fresh check question', () => {
  const state = createState(music, T0);
  const fb = submit(music, state, { questionId: 'nv-1', response: 'a', confidence: 'medium' }, T0);
  assert.equal(fb.correct, false);
  assert.equal(fb.diagnosis.type, 'misconception');
  assert.equal(fb.diagnosis.misconception.id, 'filled-longer');
  assert.equal(fb.intervention.id, 'i-filled');
  assert.ok(fb.intervention.steps.length > 0);
  assert.ok(fb.trace[0].reason.length > 0, 'trace explains the estimate change');
  const step = next(music, state, T0 + MINUTE, mulberry32(1));
  assert.equal(step.mode, 'check');
  assert.notEqual(step.question.id, 'nv-1');
  assert.ok(step.question.skills.includes('note-values'));
  const fb2 = submit(music, state, { questionId: step.question.id, response: right(step.question), confidence: 'medium', mode: 'check' }, T0 + MINUTE);
  assert.ok(fb2.events.some((e) => e.type === 'misconception-resolved'));
  assert.equal(state.pending, null);
});

test('typed answers are matched to authored error patterns', () => {
  const state = createState(music, T0);
  const fb = submit(music, state, { questionId: 'nv-3', response: ' 1 ', confidence: 'low' }, T0);
  assert.equal(fb.diagnosis.misconception.id, 'filled-longer');
});

test('a misconception with a prerequisite gap routes to remedial prerequisite work', () => {
  const state = createState(music, T0);
  submit(music, state, { questionId: 'bm-2', response: 'a', confidence: 'medium' }, T0);
  assert.deepEqual(state.remedial, { skill: 'note-values', forSkill: 'bar-math', remaining: 2 });
  state.pending = null; // skip the check to see the remedial step
  const step = next(music, state, T0 + MINUTE, mulberry32(2));
  assert.equal(step.mode, 'remedial');
  assert.ok(step.question.skills.includes('note-values'));
});

test('a correct but low-confidence response triggers an earlier recall check', () => {
  const low = createState(music, T0);
  const high = createState(music, T0);
  submit(music, low, { questionId: 'nv-1', response: 'b', confidence: 'low' }, T0);
  submit(music, high, { questionId: 'nv-1', response: 'b', confidence: 'high' }, T0);
  assert.ok(low.items['nv-1'].due < high.items['nv-1'].due);
  assert.equal(high.items['nv-1'].due - T0, DAY);
  assert.equal(low.items['nv-1'].due - T0, DAY / 2);

  // Skill-level: practising with low confidence brings the delayed recall check forward.
  const run = (confidence) => {
    const st = createState(music, T0);
    for (const [i, id] of ['nv-1', 'nv-2', 'nv-4', 'nv-3'].entries()) {
      const q = music.questions.find((x) => x.id === id);
      submit(music, st, { questionId: id, response: right(q), confidence }, T0 + i * MINUTE);
    }
    return st.skills['note-values'];
  };
  const sLow = run('low');
  const sHigh = run('high');
  assert.equal(skillStatus(sLow).status, 'practiced');
  assert.equal(skillStatus(sHigh).status, 'practiced');
  assert.ok(sLow.practicedAt + DAY * sLow.recallFactor < sHigh.practicedAt + DAY * sHigh.recallFactor);
});

test('a confident wrong answer schedules an immediate recheck', () => {
  const state = createState(music, T0);
  const fb = submit(music, state, { questionId: 'nv-5', response: '2', confidence: 'high' }, T0);
  assert.equal(fb.calibration.category, 'overconfident');
  assert.equal(next(music, state, T0 + MINUTE, mulberry32(4)).mode, 'check');
});

test('mastery cannot be earned by repeating identical answers', () => {
  const state = createState(music, T0);
  // Same question, same correct answer, 50 times over 30 days.
  for (let i = 0; i < 50; i++) {
    submit(music, state, { questionId: 'nv-1', response: 'b', confidence: 'high' }, T0 + i * 0.6 * DAY);
  }
  const s = state.skills['note-values'];
  assert.deepEqual(s.distinctCorrect, ['nv-1']);
  assert.equal(skillStatus(s).status, 'learning');
  // Immediate repeats add no evidence at all.
  const st2 = createState(music, T0);
  submit(music, st2, { questionId: 'nv-1', response: 'b', confidence: 'high' }, T0);
  const p = st2.skills['note-values'].p;
  const fb = submit(music, st2, { questionId: 'nv-1', response: 'b', confidence: 'high' }, T0 + MINUTE);
  assert.equal(fb.repeat, true);
  assert.equal(st2.skills['note-values'].p, p);
});

test('a failed delayed recall sends the skill back to practice', () => {
  const state = createState(music, T0);
  for (const [i, id] of ['nv-1', 'nv-2', 'nv-4'].entries()) {
    const q = music.questions.find((x) => x.id === id);
    submit(music, state, { questionId: id, response: right(q), confidence: 'high' }, T0 + i * MINUTE);
  }
  assert.equal(skillStatus(state.skills['note-values']).status, 'practiced');
  const later = T0 + 2 * DAY;
  const step = next(music, state, later, mulberry32(9));
  assert.equal(step.mode, 'recall');
  const fb = submit(music, state, { questionId: step.question.id, response: 'zzz', confidence: 'medium', mode: 'recall' }, later);
  assert.ok(fb.events.some((e) => e.type === 'recall-failed'));
  assert.equal(state.skills['note-values'].recall.passed, false);
});

test('teacher summary carries aggregate status only: no answers, questions or identifiers', () => {
  const { state } = perfectLearner(music, { maxSteps: 30 });
  const sum = summarizeForTeacher(music, state, T0);
  const text = JSON.stringify(sum);
  for (const q of music.questions) assert.ok(!text.includes(q.id), `summary leaks ${q.id}`);
  assert.ok(!('history' in sum) && !('items' in sum) && !('createdAt' in sum));
  assert.match(sum.day, /^\d{4}-\d{2}-\d{2}$/);
});

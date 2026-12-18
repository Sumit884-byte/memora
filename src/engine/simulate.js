// Synthetic anonymous learners for the teacher-view demo and for tests.
// Each simulated learner answers through the real engine over simulated days.

import { createState, next, submit, summarizeForTeacher } from './index.js';
import { DAY, MINUTE } from './reviewScheduler.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simulate one learner.
 * @param {object} pack
 * @param {{ seed?: number, days?: number, perSession?: number, start?: number }} [opts]
 */
export function simulateLearner(pack, { seed = 1, days = 6, perSession = 14, start = Date.UTC(2026, 0, 5, 9), snapshotEvery = 0, skipRate = 0.25 } = {}) {
  const rng = mulberry32(seed);
  const ability = Object.fromEntries(pack.skills.map((s) => [s.id, 0.15 + rng() * 0.5]));
  const favourite = pack.misconceptions.length ? pack.misconceptions[Math.floor(rng() * pack.misconceptions.length)].id : null;
  const overconfidence = rng() * 0.5;
  const state = createState(pack, start);
  let now = start;
  const snapshots = [];
  for (let d = 0; d < days; d++) {
    if (snapshotEvery && d > 0 && d % snapshotEvery === 0) snapshots.push(summarizeForTeacher(pack, state, start + d * DAY));
    if (d > 0 && rng() < skipRate) continue; // skipped a day
    now = start + d * DAY;
    for (let i = 0; i < perSession; i++) {
      const step = next(pack, state, now, rng);
      if (step.done) break;
      const q = step.question;
      const a = q.skills.reduce((acc, s) => acc * ability[s], 1) ** (1 / q.skills.length);
      const difficultyPenalty = (q.difficulty - 1) * 0.08;
      const correct = rng() < a - difficultyPenalty;
      const response = correct ? correctResponse(q) : wrongResponse(q, favourite, rng);
      const confidence = correct
        ? (rng() < 0.6 ? 'high' : rng() < 0.5 ? 'medium' : 'low')
        : (rng() < overconfidence ? 'high' : rng() < 0.5 ? 'medium' : 'low');
      submit(pack, state, { questionId: q.id, response, confidence, mode: step.mode }, now);
      for (const s of q.skills) ability[s] = Math.min(0.97, ability[s] + (correct ? 0.02 : 0.04)); // learning from feedback
      now += 2 * MINUTE;
    }
  }
  // Snapshot the class the morning after the last session, when recall checks come due.
  const snapshot = start + days * DAY;
  const summary = summarizeForTeacher(pack, state, snapshot);
  if (snapshotEvery) snapshots.push(summary);
  return { state, summary, snapshots, now };
}

function correctResponse(q) {
  return q.kind === 'choice' ? q.answer : q.accept[0];
}

function wrongResponse(q, favourite, rng) {
  if (q.kind === 'choice') {
    const wrong = q.choices.filter((c) => c.id !== q.answer);
    const fav = wrong.find((c) => c.misconception === favourite);
    if (fav && rng() < 0.6) return fav.id;
    return wrong[Math.floor(rng() * wrong.length)].id;
  }
  const pats = q.errorPatterns ?? [];
  const fav = pats.find((p) => p.misconception === favourite);
  if (fav && rng() < 0.6) return fav.answers[0];
  if (pats.length && rng() < 0.5) return pats[Math.floor(rng() * pats.length)].answers[0];
  return 'not sure';
}

/** A synthetic class of anonymous learners: returns their aggregate summaries only. */
export function syntheticCohort(pack, { size = 24, seed = 2026 } = {}) {
  const out = [];
  for (let i = 0; i < size; i++) {
    out.push(simulateLearner(pack, { seed: seed + i * 7919, days: 3 + (i % 6) }).summary);
  }
  return out;
}

/**
 * The same synthetic class handing in a summary at the end of each week, for
 * the teacher trend demo. Learners practise on some days only, so the class
 * improves unevenly. Returns summaries only.
 */
export function syntheticClassHistory(pack, { size = 24, seed = 2026, weeks = 4 } = {}) {
  const out = [];
  for (let i = 0; i < size; i++) {
    const { snapshots } = simulateLearner(pack, { seed: seed + i * 7919, days: weeks * 7, perSession: 6, snapshotEvery: 7, skipRate: 0.55 });
    out.push(...snapshots);
  }
  return out;
}

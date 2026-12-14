// Chapter tests: a fixed set of questions answered without feedback, then
// scored through the normal engine so the answers count as evidence, and
// analysed (score, time, skills, misconceptions, confidence).

import { submit } from './index.js';
import { isUnlocked } from './masteryRules.js';

/**
 * @param {{ count?: number, difficulty?: 'mixed'|1|2|3, skills?: string[]|null, includeTransfer?: boolean, minutes?: number|null, only?: string[]|null }} settings
 * `only` limits the test to these question ids (a test made from mistakes, bookmarks or a booster set).
 */
export function buildTest(pack, state, settings, rng = Math.random, now = Date.now()) {
  const { count = 10, difficulty = 'mixed', skills = null, includeTransfer = false, minutes = null, only = null } = settings;
  let pool = only ? [...pack.questions, ...pack.transferQuestions].filter((q) => only.includes(q.id)) : [...pack.questions, ...(includeTransfer ? pack.transferQuestions : [])];
  if (skills?.length) pool = pool.filter((q) => q.skills.some((s) => skills.includes(s)));
  if (difficulty !== 'mixed') pool = pool.filter((q) => q.difficulty === Number(difficulty));

  // Prefer questions that will give new evidence (unseen or due), and skills already unlocked.
  const rank = (q) => {
    const it = state.items[q.id];
    const evidence = !it || it.due <= now ? 0 : 2;
    const locked = q.skills.every((s) => isUnlocked(pack, state, s)) ? 0 : 1;
    return evidence + locked + rng();
  };
  // Round-robin across skills so one skill does not dominate.
  const bySkill = new Map();
  for (const q of [...pool].sort((a, b) => rank(a) - rank(b))) {
    const k = q.skills[0];
    if (!bySkill.has(k)) bySkill.set(k, []);
    bySkill.get(k).push(q);
  }
  const picked = [];
  while (picked.length < count && [...bySkill.values()].some((l) => l.length)) {
    for (const list of bySkill.values()) {
      if (list.length && picked.length < count) picked.push(list.shift());
    }
  }
  // Present in a gentle order: easier first.
  picked.sort((a, b) => a.difficulty - b.difficulty || rng() - 0.5);

  return {
    id: `test-${now.toString(36)}-${Math.floor(rng() * 1e6).toString(36)}`,
    packId: pack.id,
    createdAt: now,
    settings: { count, difficulty, skills, includeTransfer, minutes, only },
    questionIds: picked.map((q) => q.id),
    answers: {},
    current: 0,
    elapsedMs: 0,
    finishedAt: null,
    result: null,
  };
}

/** Record the test's answers in the engine and build the analysis. Mutates state and test. */
export function finishTest(pack, state, test, now = Date.now()) {
  const results = [];
  for (const id of test.questionIds) {
    const a = test.answers[id];
    if (!a?.response) {
      results.push({ id, answered: false });
      continue;
    }
    const fb = submit(pack, state, { questionId: id, response: a.response, confidence: a.confidence ?? 'medium', mode: 'test', ms: a.ms }, now);
    results.push({
      id,
      answered: true,
      correct: fb.correct,
      confidence: a.confidence ?? 'medium',
      misconception: fb.diagnosis?.type === 'misconception' ? fb.diagnosis.misconception.id : null,
      prerequisite: fb.diagnosis?.type === 'prerequisite' ? fb.diagnosis.skill.id : null,
      repeat: fb.repeat,
      ms: a.ms ?? null,
    });
  }
  // A test is not the place for an immediate corrective loop; Learn will pick up reviews.
  state.pending = null;

  const answered = results.filter((r) => r.answered);
  const correct = answered.filter((r) => r.correct);
  const bySkill = {};
  for (const r of results) {
    const q = [...pack.questions, ...pack.transferQuestions].find((x) => x.id === r.id);
    for (const s of q.skills) {
      bySkill[s] ??= { total: 0, correct: 0 };
      bySkill[s].total += 1;
      if (r.correct) bySkill[s].correct += 1;
    }
  }
  const misconceptions = {};
  for (const r of answered) if (r.misconception) misconceptions[r.misconception] = (misconceptions[r.misconception] ?? 0) + 1;
  const timed = answered.filter((r) => Number.isFinite(r.ms));

  test.finishedAt = now;
  test.result = {
    total: test.questionIds.length,
    answered: answered.length,
    correct: correct.length,
    accuracy: answered.length ? correct.length / answered.length : 0,
    totalMs: test.elapsedMs,
    avgMs: timed.length ? timed.reduce((s, r) => s + r.ms, 0) / timed.length : null,
    bySkill,
    misconceptions,
    confidentWrong: answered.filter((r) => !r.correct && r.confidence === 'high').length,
    unsureRight: answered.filter((r) => r.correct && r.confidence === 'low').length,
    repeats: answered.filter((r) => r.repeat).length,
    results,
  };
  return test.result;
}

/** Has the time limit run out? */
export function timeUp(test) {
  return !!test.settings.minutes && test.elapsedMs >= test.settings.minutes * 60_000;
}

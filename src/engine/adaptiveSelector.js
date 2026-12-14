// Chooses the next activity. Priority, highest first:
//   1. check     – a tracked question straight after a corrective activity
//   2. remedial  – questions on a weak prerequisite
//   3. recall    – the delayed recall check for a practised skill
//   4. transfer  – a new-context question for a recalled skill
//   5. review    – any question whose scheduled review is due
//   6. practice  – new questions on the least-secure unlocked skill
// Every choice comes with a plain-language reason.

import { THRESHOLDS, skillStatus, isDelayedRecall, isUnlocked } from './masteryRules.js';
import { dueItems, nextDueTime } from './reviewScheduler.js';

export function targetDifficulty(p) {
  if (p < 0.45) return 1;
  if (p < 0.7) return 2;
  return 3;
}

/**
 * @returns {{ question: object, mode: string, skill: string, reason: string }
 *         | { done: true, nextDueAt: number|null, reason: string }}
 */
export function selectNext(pack, state, now, rng = Math.random, opts = {}) {
  const skillName = (id) => pack.skills.find((s) => s.id === id)?.name ?? id;
  const eligible = (q) => {
    const it = state.items[q.id];
    return !it || it.due <= now;
  };
  if (opts.only) return selectFromSet(pack, state, now, rng, opts.only, eligible);
  const pick = (pool, skillId, { difficulty, exclude = [], preferFresh = true } = {}) => {
    const cands = pool.filter((q) =>
      q.skills.includes(skillId) && eligible(q) && q.id !== state.lastQuestionId && !exclude.includes(q.id));
    if (!cands.length) return null;
    const scored = cands.map((q) => ({
      q,
      score: (difficulty ? Math.abs(q.difficulty - difficulty) * 2 : 0)
        + (preferFresh && state.items[q.id] ? 1.5 : 0)
        + rng() * 0.9,
    }));
    scored.sort((a, b) => a.score - b.score);
    return scored[0].q;
  };
  const p = (id) => state.skills[id]?.p ?? 0;

  // 1. Check question after a corrective activity
  if (state.pending) {
    const { skill, excludeIds } = state.pending;
    const q = pick(pack.questions, skill, { difficulty: Math.max(1, targetDifficulty(p(skill)) - 1), exclude: excludeIds });
    if (q) return { question: q, mode: 'check', skill, reason: `A fresh question on "${skillName(skill)}" to check the corrective activity worked.` };
    state.pending = null;
  }

  // 2. Remedial prerequisite work
  if (state.remedial) {
    const { skill, forSkill, remaining } = state.remedial;
    if (remaining > 0 && p(skill) < THRESHOLDS.practiced) {
      const q = pick(pack.questions, skill, { difficulty: 1 });
      if (q) return { question: q, mode: 'remedial', skill, reason: `"${skillName(forSkill)}" builds on "${skillName(skill)}", so we strengthen that first.` };
    }
    state.remedial = null;
  }

  // 3. Delayed recall checks
  for (const s of pack.skills) {
    if (isDelayedRecall(state.skills[s.id], now)) {
      const q = pick(pack.questions, s.id, { difficulty: 2 });
      if (q) return { question: q, mode: 'recall', skill: s.id, reason: `Some time has passed since you practised "${s.name}". Can you still do it?` };
    }
  }

  // 4. Transfer questions
  for (const s of pack.skills) {
    const st = state.skills[s.id];
    if (skillStatus(st).status === 'recalled' && !st.transfer?.passed) {
      const q = pick(pack.transferQuestions, s.id);
      if (q) return { question: q, mode: 'transfer', skill: s.id, reason: `You recalled "${s.name}". Now use it somewhere new.` };
    }
  }

  // 5. Due reviews
  const byId = new Map(pack.questions.map((q) => [q.id, q]));
  for (const id of dueItems(state.items, now)) {
    const q = byId.get(id);
    if (!q || id === state.lastQuestionId) continue;
    if (!q.skills.every((sk) => isUnlocked(pack, state, sk))) continue;
    return { question: q, mode: 'review', skill: q.skills[0], reason: 'This question is due for review.' };
  }

  // 6. Practice on the least-secure unlocked skill still being learned
  const learning = pack.skills
    .filter((s) => ['not-started', 'learning'].includes(skillStatus(state.skills[s.id]).status))
    .filter((s) => isUnlocked(pack, state, s.id))
    .sort((a, b) => {
      const sa = state.skills[a.id];
      const sb = state.skills[b.id];
      // Skills already in progress first (finish what you started), then lowest estimate.
      if ((sa.attempts > 0) !== (sb.attempts > 0)) return sa.attempts > 0 ? -1 : 1;
      return sa.p - sb.p;
    });
  for (const s of learning) {
    const q = pick(pack.questions, s.id, { difficulty: targetDifficulty(p(s.id)) });
    if (q) {
      const why = state.skills[s.id].attempts === 0
        ? `Starting "${s.name}".`
        : `"${s.name}" is the least secure skill you are working on (difficulty matched to your estimate).`;
      return { question: q, mode: 'practice', skill: s.id, reason: why };
    }
  }

  const nextDueAt = nextDueTime(state, now);
  return {
    done: true,
    nextDueAt,
    reason: nextDueAt
      ? 'Nothing is due right now. Spacing practice out is what makes it stick, so come back later for your recall checks.'
      : 'Every skill in this pack is durable. Well done.',
  };
}

/**
 * Focused practice on a chosen set (a difficulty band, mistakes, bookmarks…).
 * Questions that would give new evidence come first; once only recent repeats
 * remain they are still offered, clearly marked as not changing progress.
 */
function selectFromSet(pack, state, now, rng, only, eligible) {
  const pool = [...pack.questions, ...pack.transferQuestions]
    .filter((q) => only.has(q.id) && q.id !== state.lastQuestionId);
  if (!pool.length) return { done: true, nextDueAt: null, setEmpty: true, reason: 'There are no more questions in this set right now.' };
  const fresh = pool.filter(eligible);
  const list = fresh.length ? fresh : pool;
  const scored = list.map((q) => {
    const p = state.skills[q.skills[0]]?.p ?? 0;
    return {
      q,
      score: (state.items[q.id] ? 1 : 0) + Math.abs(q.difficulty - targetDifficulty(p)) * 0.5 + rng() * 0.9,
    };
  }).sort((a, b) => a.score - b.score);
  const q = scored[0].q;
  return {
    question: q,
    mode: 'focus',
    skill: q.skills[0],
    reason: fresh.length
      ? 'From the set you chose. It counts towards your progress.'
      : 'Practice only: you answered this recently, so it will not change your progress until it is due again.',
  };
}

// Chooses the next activity. Priority, highest first:
//   1. check     – a tracked question straight after a corrective activity
//   2. remedial  – questions on a weak prerequisite
//   3. recall    – the delayed recall check for a practised skill
//   4. transfer  – a new-context question for a recalled skill
//   5. review    – any question whose scheduled review is due
//   6. practice  – new questions on the least-secure unlocked skill
// Every choice comes with a plain-language reason.
//
// Within a step, questions are scored so that: questions testing a
// misconception this learner still shows come first (a check after a
// corrective activity strongly prefers the misconception it was about);
// questions already answered correctly several times come last; difficulty
// follows the mastery estimate. Weak skills (low estimate, open
// misconceptions, recent overconfident errors, lapses) are practised and
// reviewed first.

import { THRESHOLDS, skillStatus, isDelayedRecall, isUnlocked } from './masteryRules.js';
import { dueItems, nextDueTime } from './reviewScheduler.js';

/** Misconceptions a question can reveal. */
function revealed(q) {
  const ids = [];
  for (const c of q.choices ?? []) if (c.misconception) ids.push(c.misconception);
  for (const e of q.errorPatterns ?? []) if (e.misconception) ids.push(e.misconception);
  return ids;
}

/** Misconceptions seen more often than they were shown to be fixed. */
export function openMisconceptions(state) {
  const open = new Set();
  for (const [id, n] of Object.entries(state.misconceptionCounts ?? {})) {
    if (n > (state.resolvedMisconceptions?.[id] ?? 0)) open.add(id);
  }
  return open;
}

/**
 * How much a skill needs work, 0 (none) and up. Mastery estimate first, then
 * evidence from history: open misconceptions on it, sure-but-wrong answers in
 * the last 20 attempts, and lapses after it had been secure.
 */
export function skillWeakness(pack, state, skillId) {
  const st = state.skills[skillId];
  if (!st) return 0;
  const open = openMisconceptions(state);
  const mis = pack.misconceptions.filter((m) => open.has(m.id) && m.skills.includes(skillId)).length;
  const qSkills = new Map([...pack.questions, ...pack.transferQuestions].map((q) => [q.id, q.skills]));
  const recent = (state.history ?? []).filter((e) => qSkills.get(e.questionId)?.includes(skillId)).slice(-20);
  const sureWrong = recent.filter((e) => !e.correct && e.confidence === 'high').length;
  return (1 - st.p) + 0.15 * Math.min(mis, 3) + 0.1 * Math.min(sureWrong, 3) + 0.1 * Math.min(st.lapses ?? 0, 2);
}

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
  const open = openMisconceptions(state);
  const pick = (pool, skillId, { difficulty, exclude = [], preferFresh = true, target = null } = {}) => {
    const cands = pool.filter((q) =>
      q.skills.includes(skillId) && eligible(q) && q.id !== state.lastQuestionId && !exclude.includes(q.id));
    if (!cands.length) return null;
    const scored = cands.map((q) => {
      const it = state.items[q.id];
      const tests = revealed(q);
      return {
        q,
        score: (difficulty ? Math.abs(q.difficulty - difficulty) * 2 : 0)
          + (preferFresh && it ? 1.5 : 0)
          // Already answered correctly twice or more: little left to learn from it.
          + (it && it.lastCorrect && (it.correctCount ?? 0) >= 2 ? 2 : 0)
          - (target && tests.includes(target) ? 3 : 0)
          - (tests.some((m) => open.has(m)) ? 0.8 : 0)
          + rng() * 0.9,
      };
    });
    scored.sort((a, b) => a.score - b.score);
    return scored[0].q;
  };
  const p = (id) => state.skills[id]?.p ?? 0;

  // 1. Check question after a corrective activity
  if (state.pending) {
    const { skill, excludeIds, misconception } = state.pending;
    const q = pick(pack.questions, skill, { difficulty: Math.max(1, targetDifficulty(p(skill)) - 1), exclude: excludeIds, target: misconception });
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

  // 5. Due reviews: weakest skills first; well-learned items on durable skills last.
  const byId = new Map(pack.questions.map((q) => [q.id, q]));
  const weakness = new Map(pack.skills.map((s) => [s.id, skillWeakness(pack, state, s.id)]));  // once per selection
  const due = dueItems(state.items, now)
    .map((id, overdueRank) => ({ id, q: byId.get(id), overdueRank }))
    .filter(({ id, q }) => q && id !== state.lastQuestionId && q.skills.every((sk) => isUnlocked(pack, state, sk)))
    .map((d) => {
      const it = state.items[d.id];
      const settled = it.lastCorrect && it.box >= 3 && skillStatus(state.skills[d.q.skills[0]]).status === 'durable';
      return { ...d, settled, w: Math.max(...d.q.skills.map((sk) => weakness.get(sk) ?? 0)) };
    })
    .sort((a, b) => a.settled - b.settled || b.w - a.w || a.overdueRank - b.overdueRank);
  if (due.length) {
    const { q } = due[0];
    return { question: q, mode: 'review', skill: q.skills[0], reason: 'This question is due for review.' };
  }

  // 6. Practice on the least-secure unlocked skill still being learned
  const learning = pack.skills
    .filter((s) => ['not-started', 'learning'].includes(skillStatus(state.skills[s.id]).status))
    .filter((s) => isUnlocked(pack, state, s.id))
    .sort((a, b) => {
      const sa = state.skills[a.id];
      const sb = state.skills[b.id];
      // Skills already in progress first (finish what you started), then the weakest.
      if ((sa.attempts > 0) !== (sb.attempts > 0)) return sa.attempts > 0 ? -1 : 1;
      return weakness.get(b.id) - weakness.get(a.id);
    });
  for (const s of learning) {
    const q = pick(pack.questions, s.id, { difficulty: targetDifficulty(p(s.id)) });
    if (q) {
      const why = state.skills[s.id].attempts === 0
        ? `Starting "${s.name}".`
        : `"${s.name}" needs the most work of the skills you are on (difficulty matched to your estimate).`;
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

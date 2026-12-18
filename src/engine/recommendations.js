// What to learn next, as a ranked list a study planner or dashboard can show.
// Each item says what kind of work it is, which skill, roughly how long, and
// why, in plain language. Built from mastery, the review schedule, the
// dependency map and the learner's mistake history. Read-only.

import { skillStatus, isDelayedRecall, isUnlocked, statusRank } from './masteryRules.js';
import { dueItems } from './reviewScheduler.js';
import { revisionBeforeAdvancing } from './dependencyMap.js';
import { learningAnalytics, mistakePatterns, needsRepeatedPractice } from './learningDNA.js';

export const MINUTES_PER_QUESTION = 1.5;

/** Ranked kinds; lower comes first. */
export const KIND_RANK = Object.freeze({
  'revise-prerequisite': 0,
  'fix-misconception': 1,
  'recall-check': 2,
  review: 3,
  strengthen: 4,
  transfer: 5,
  continue: 6,
});

/**
 * @param {{ limit?: number, minutes?: number }} [opts] minutes = time available; items are cut to fit (at least one is kept)
 * @returns {{ kind: string, skill: string, skillName: string, questions: number, minutes: number, reason: string, misconception?: string, intervention?: string, prerequisiteFor?: string[] }[]}
 */
export function recommendations(pack, state, now = Date.now(), { limit = 6, minutes = null } = {}) {
  const name = (id) => pack.skills.find((s) => s.id === id)?.name ?? id;
  const st = (id) => state.skills?.[id];
  const out = [];
  const push = (kind, skill, questions, reason, extra = {}) => {
    if (out.some((r) => r.skill === skill && r.kind === kind)) return;
    out.push({ kind, skill, skillName: name(skill), questions, minutes: Math.ceil(questions * MINUTES_PER_QUESTION), reason, ...extra });
  };

  for (const r of revisionBeforeAdvancing(pack, state)) {
    push('revise-prerequisite', r.skill, 3, r.reason, { prerequisiteFor: r.blocks });
  }

  const mistakes = mistakePatterns(pack, state, now);
  for (const m of mistakes.filter((x) => x.status === 'active' && x.recurring)) {
    const skill = m.skills.find((s) => isUnlocked(pack, state, s)) ?? m.skills[0];
    push('fix-misconception', skill, 3, `"${m.label}" has come up ${m.count} times. Work through the fix, then try a few questions that test it.`, { misconception: m.id, intervention: m.intervention });
  }

  for (const s of pack.skills) {
    if (isDelayedRecall(st(s.id), now)) push('recall-check', s.id, 1, `A day or more has passed since you practised "${s.name}". One question shows whether it stuck.`);
  }

  const byId = new Map(pack.questions.map((q) => [q.id, q]));
  const dueBySkill = new Map();
  for (const id of dueItems(state.items ?? {}, now)) {
    const q = byId.get(id);
    if (!q || !q.skills.every((k) => isUnlocked(pack, state, k))) continue;
    dueBySkill.set(q.skills[0], (dueBySkill.get(q.skills[0]) ?? 0) + 1);
  }
  for (const [skill, n] of [...dueBySkill.entries()].sort((a, b) => (st(a[0])?.p ?? 0) - (st(b[0])?.p ?? 0))) {
    push('review', skill, n, `${n} question${n === 1 ? ' is' : 's are'} due for spaced review.`);
  }

  const analytics = learningAnalytics(pack, state, now);
  for (const r of needsRepeatedPractice(pack, state, now, analytics, mistakes)) {
    push('strengthen', r.skill, 4, r.reasons[0]);
  }

  for (const s of pack.skills) {
    const k = st(s.id);
    if (skillStatus(k).status === 'recalled' && !k.transfer?.passed) push('transfer', s.id, 1, `You remember "${s.name}". Now use it in a new situation.`);
  }

  const learning = pack.skills
    .filter((s) => statusRank(skillStatus(st(s.id)).status) < statusRank('practiced') && isUnlocked(pack, state, s.id))
    .sort((a, b) => ((st(b.id)?.attempts ?? 0) > 0) - ((st(a.id)?.attempts ?? 0) > 0) || (st(a.id)?.p ?? 0) - (st(b.id)?.p ?? 0));
  for (const s of learning.slice(0, 2)) {
    push('continue', s.id, 5, (st(s.id)?.attempts ?? 0) ? `Keep building "${s.name}".` : `Start "${s.name}": everything it builds on is in place.`);
  }

  out.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
  let list = out.slice(0, limit);
  if (Number.isFinite(minutes) && minutes > 0) {
    let used = 0;
    list = list.filter((r, i) => {
      if (i > 0 && used + r.minutes > minutes) return false;
      used += r.minutes;
      return true;
    });
  }
  return list;
}

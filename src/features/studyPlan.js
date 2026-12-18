// Intelligent study planner: one plan for today across every subject the
// learner has started, sized to the time they say they have. Built on the
// engine's recommendations(), so it recalculates whenever progress changes
// (it is a pure function of the saved states). See docs/student-features.md.

import { recommendations, KIND_RANK } from '../engine/recommendations.js';
import { questionMisconceptions } from '../engine/boosters.js';
import { isUnlocked } from '../engine/masteryRules.js';
import { dueItems } from '../engine/reviewScheduler.js';

export const TIME_CHOICES = [10, 20, 30, 45, 60];
export const DEFAULT_MINUTES = 20;
const PER_PACK = 6;

/**
 * Question ids that a plan item should practise, or null to let the engine
 * choose (recall checks and new situations are picked by the engine itself).
 */
export function focusIds(pack, state, item, now) {
  const unlocked = (q) => q.skills.every((s) => isUnlocked(pack, state, s));
  switch (item.kind) {
    case 'recall-check':
    case 'transfer':
      return null;
    case 'fix-misconception': {
      const ids = pack.questions.filter((q) => unlocked(q) && questionMisconceptions(q).includes(item.misconception)).map((q) => q.id);
      return ids.length ? ids : null;
    }
    case 'review': {
      const due = new Set(dueItems(state.items ?? {}, now));
      const ids = pack.questions.filter((q) => due.has(q.id) && q.skills.includes(item.skill) && unlocked(q)).map((q) => q.id);
      return ids.length ? ids : null;
    }
    default: {
      const ids = pack.questions.filter((q) => q.skills.includes(item.skill) && unlocked(q)).map((q) => q.id);
      return ids.length ? ids : null;
    }
  }
}

/**
 * @param {{ pack: object, state: object|null }[]} entries every installed subject, raw (unlocalised) packs
 * @param {number} now
 * @param {{ minutes?: number, currentPackId?: string }} [opts]
 * @returns {{ minutes: number, planned: number, items: object[], left: number, started: boolean }}
 *   items: { packId, subject, topic, kind, skill, skillName, questions, minutes, reason, focus: string[]|null, misconception?, intervention? }
 *   left: how many more recommendations did not fit in the time.
 */
export function studyPlan(entries, now, { minutes = DEFAULT_MINUTES, currentPackId = null } = {}) {
  const started = entries.filter((e) => e.state && (e.state.history?.length || Object.keys(e.state.items ?? {}).length));
  const pool = [];
  // Subjects in progress; if none, the one the learner has open, so a new learner still gets a plan.
  const sources = started.length ? started : entries.filter((e) => e.state && e.pack.id === currentPackId).slice(0, 1);
  sources.forEach((e, order) => {
    for (const r of recommendations(e.pack, e.state, now, { limit: PER_PACK })) {
      pool.push({ ...r, packId: e.pack.id, subject: e.pack.subject, topic: e.pack.topic, order, focus: focusIds(e.pack, e.state, r, now) });
    }
  });
  // Most urgent kinds first; within a kind, alternate subjects so one does not crowd out the rest.
  const seenPerKind = new Map();
  for (const r of pool) {
    const key = `${r.kind}:${r.packId}`;
    seenPerKind.set(key, (seenPerKind.get(key) ?? 0) + 1);
    r.turn = seenPerKind.get(key);
  }
  pool.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.turn - b.turn || a.order - b.order);

  const items = [];
  let used = 0;
  for (const r of pool) {
    if (items.length && used + r.minutes > minutes) continue;
    used += r.minutes;
    const { turn, order, ...item } = r;
    items.push(item);
  }
  return { minutes, planned: used, items, left: pool.length - items.length, started: started.length > 0 };
}

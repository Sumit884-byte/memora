// Mastery is earned through evidence over time, not streaks:
//   practised  -> enough distinct items correct and a high estimate
//   recalled   -> a correct answer on the skill after a delay (RECALL_DELAY_MIN)
//   durable    -> plus a correct transfer question in a new context
// Repeating the same question before it is due gives no new evidence.

import { MINUTE, RECALL_DELAY_MIN } from './reviewScheduler.js';

export const THRESHOLDS = Object.freeze({
  practiced: 0.8,
  durable: 0.85,
  minDistinctCorrect: 3,
  unlock: 0.6, // prerequisite estimate needed before a dependent skill is introduced
});

export const STATUSES = ['not-started', 'learning', 'practiced', 'recalled', 'durable'];

/**
 * @param {object} s skill state
 * @returns {{ status: string, missing: string[] }} missing = what is still needed, in plain language
 */
export function skillStatus(s) {
  if (!s || s.attempts === 0) return { status: 'not-started', missing: ['Answer a first question.'] };
  const missing = [];
  const distinct = s.distinctCorrect.length;
  if (distinct < THRESHOLDS.minDistinctCorrect) {
    missing.push(`Get ${THRESHOLDS.minDistinctCorrect - distinct} more different question${THRESHOLDS.minDistinctCorrect - distinct === 1 ? '' : 's'} right.`);
  }
  if (s.p < THRESHOLDS.practiced) missing.push('Raise the estimate with more correct answers.');
  if (missing.length) return { status: 'learning', missing };
  if (!s.recall?.passed) {
    return { status: 'practiced', missing: ['Pass a recall check after a delay (at least a day later; sooner if you were unsure).'] };
  }
  if (!s.transfer?.passed) return { status: 'recalled', missing: ['Use the skill in a new situation (transfer question).'] };
  if (s.p < THRESHOLDS.durable) return { status: 'recalled', missing: ['Rebuild the estimate after a recent mistake.'] };
  return { status: 'durable', missing: [] };
}

export function statusRank(status) {
  return STATUSES.indexOf(status);
}

/** When the skill's delayed recall check becomes available. */
export function recallAvailableAt(s) {
  if (s.practicedAt == null) return null;
  return s.practicedAt + RECALL_DELAY_MIN * MINUTE * (s.recallFactor ?? 1);
}

/** A correct answer counts as delayed recall when the skill was practised and the delay has passed. */
export function isDelayedRecall(s, now) {
  const at = recallAvailableAt(s);
  return at != null && !s.recall?.passed && now >= at;
}

/** Is a skill unlocked (all its prerequisites estimated well enough)? */
export function isUnlocked(pack, state, skillId) {
  return pack.prerequisites
    .filter((p) => p.skill === skillId)
    .every((p) => p.requires.every((r) => (state.skills[r]?.p ?? 0) >= THRESHOLDS.unlock || statusRank(skillStatus(state.skills[r]).status) >= 2));
}

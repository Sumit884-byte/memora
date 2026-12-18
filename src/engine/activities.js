// Results from interactive activities (diagrams, simulations, explorations)
// built by the learning-experience side. They are weaker evidence than a
// scored question: an activity can be completed by trial and error, so the
// mastery update is gentle, and activities never count towards the distinct
// questions, recall or transfer that the mastery ladder requires.

import { updateMastery } from './knowledgeTracing.js';

export const ACTIVITY_LIMIT = 500;
export const ACTIVITY_BKT = Object.freeze({ pGuess: 0.5, pSlip: 0.25, pLearn: 0.03 });
export const ACTIVITY_PASS = 0.7;

/**
 * @param {{ activityId: string, skill: string, correct?: boolean, score?: number, confidence?: 'low'|'medium'|'high', ms?: number }} result
 *   Give `correct`, or a `score` from 0 to 1 (passed when >= ACTIVITY_PASS).
 * @returns {{ skill: string, correct: boolean, before: number, after: number, reason: string }}
 */
export function recordActivityResult(pack, state, result, now = Date.now()) {
  const { activityId, skill } = result ?? {};
  if (typeof activityId !== 'string' || !activityId) throw new Error('activityId is required.');
  if (!pack.skills.some((s) => s.id === skill) || !state.skills?.[skill]) throw new Error(`Unknown skill "${skill}".`);
  const score = Number.isFinite(result.score) ? Math.min(1, Math.max(0, result.score)) : null;
  const correct = typeof result.correct === 'boolean' ? result.correct : score != null ? score >= ACTIVITY_PASS : null;
  if (correct == null) throw new Error('Give correct (true/false) or a score from 0 to 1.');

  const s = state.skills[skill];
  const u = updateMastery(s.p, correct, ACTIVITY_BKT);
  s.p = u.after;
  const entry = { at: now, activityId, skill, correct, score, confidence: result.confidence ?? null, ms: Number.isFinite(result.ms) ? Math.round(result.ms) : null };
  state.activities ??= [];
  state.activities.push(entry);
  if (state.activities.length > ACTIVITY_LIMIT) state.activities.splice(0, state.activities.length - ACTIVITY_LIMIT);
  const reason = `Activity ${correct ? 'completed' : 'not yet completed'}: a small ${correct ? 'rise' : 'drop'} in the estimate, because activities are lighter evidence than questions.`;
  state.trace?.push({ at: now, skill, before: u.before, after: u.after, reason });
  return { skill, correct, before: u.before, after: u.after, reason };
}

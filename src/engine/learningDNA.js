// Learning DNA: a learner's profile built from their own answer history on
// this device. It describes patterns with the evidence behind them and how
// recent that evidence is. It never assigns a fixed label: every pattern is
// computed from a recent window and needs a minimum amount of evidence, so it
// changes as the learner does. Read-only. Heuristic, not a diagnosis.

import { skillStatus, statusRank } from './masteryRules.js';
import { BOX_INTERVALS_MIN, DAY, RECALL_DELAY_MIN, MINUTE } from './reviewScheduler.js';
import { calibrationProfile, evidenceStrength } from './confidenceCalibration.js';
import { questionMisconceptions } from './boosters.js';

export const MIN_EVIDENCE = 3; // answers in a measure before an accuracy is reported as meaningful
export const RECENT_DAYS = 30;
const WEEK = 7 * DAY;

const ratio = (c, n) => (n ? c / n : null);
const measure = () => ({ n: 0, correct: 0, accuracy: null, enough: false });
const finish = (m) => Object.assign(m, { accuracy: ratio(m.correct, m.n), enough: m.n >= MIN_EVIDENCE });

function questionIndex(pack) {
  const map = new Map();
  for (const q of pack.questions) map.set(q.id, { q, transfer: false });
  for (const q of pack.transferQuestions) map.set(q.id, { q, transfer: true });
  return map;
}

/**
 * Walk the history once and label each answer:
 *   application = a transfer question (the idea used somewhere new)
 *   recall      = a non-transfer answer at least a day after the skill was last seen
 *   practice    = everything else (understanding while learning)
 * Answers to questions no longer in the pack are skipped.
 */
export function classifyHistory(pack, state) {
  const idx = questionIndex(pack);
  const lastSeen = {};
  const out = [];
  for (const e of [...(state.history ?? [])].sort((a, b) => a.at - b.at)) {
    const hit = idx.get(e.questionId);
    if (!hit) continue;
    const skills = hit.q.skills.filter((s) => pack.skills.some((k) => k.id === s));
    const gap = Math.min(...skills.map((s) => (lastSeen[s] == null ? Infinity : e.at - lastSeen[s])));
    const kind = hit.transfer ? 'application' : Number.isFinite(gap) && gap >= RECALL_DELAY_MIN * MINUTE ? 'recall' : 'practice';
    out.push({ ...e, skills, kind, question: hit.q });
    for (const s of skills) lastSeen[s] = e.at;
  }
  return out;
}

/**
 * Rough retention estimate for a skill: halves every "stability" days since
 * the last correct answer, where stability is the typical review interval its
 * questions have reached. A planning heuristic, not a validated forgetting model.
 */
export function retentionEstimate(pack, state, skillId, now) {
  const items = pack.questions.filter((q) => q.skills.includes(skillId)).map((q) => state.items?.[q.id]).filter(Boolean);
  const lastCorrectAt = Math.max(-Infinity, ...items.filter((it) => it.lastCorrect).map((it) => it.lastAt ?? -Infinity));
  if (!Number.isFinite(lastCorrectAt)) return { strength: null, stabilityDays: null, daysSince: null, fading: false };
  const intervals = items.map((it) => (it.lastCorrect ? BOX_INTERVALS_MIN[it.box ?? 0] : BOX_INTERVALS_MIN[0]) / 1440).sort((a, b) => a - b);
  const stabilityDays = Math.max(0.25, intervals[Math.floor(intervals.length / 2)]);
  const daysSince = Math.max(0, (now - lastCorrectAt) / DAY);
  const strength = 2 ** (-daysSince / stabilityDays);
  const status = skillStatus(state.skills?.[skillId]).status;
  return { strength, stabilityDays, daysSince, fading: statusRank(status) >= statusRank('practiced') && strength < 0.5 };
}

/**
 * Per-skill learning analytics: understanding, recall and application are
 * measured separately, because a learner can do one without the others.
 */
export function learningAnalytics(pack, state, now = Date.now()) {
  const classified = classifyHistory(pack, state);
  return pack.skills.map((s) => {
    const st = state.skills?.[s.id];
    const m = { practice: measure(), recall: measure(), application: measure() };
    for (const e of classified) {
      if (!e.skills.includes(s.id) || e.repeat) continue;
      m[e.kind].n += 1;
      if (e.correct) m[e.kind].correct += 1;
    }
    return {
      id: s.id,
      name: s.name,
      status: skillStatus(st).status,
      p: st?.p ?? 0,
      attempts: st?.attempts ?? 0,
      understanding: finish(m.practice),
      recall: finish(m.recall),
      application: finish(m.application),
      retention: retentionEstimate(pack, state, s.id, now),
      lapses: st?.lapses ?? 0,
      activities: activitySummary(state, s.id),
    };
  });
}

function activitySummary(state, skillId) {
  const list = (state.activities ?? []).filter((a) => a.skill === skillId);
  return { n: list.length, correct: list.filter((a) => a.correct).length };
}

/**
 * Misconceptions this learner has shown, with where they stand now.
 *   active    – seen, and not answered correctly on a question that tests it since
 *   improving – answered correctly at least twice since it last appeared
 *   resolved  – correct at least three times since, including once a day or more later
 */
export function mistakePatterns(pack, state, now = Date.now()) {
  const classified = classifyHistory(pack, state);
  return pack.misconceptions.map((m) => {
    const hits = classified.filter((e) => e.misconception === m.id);
    if (!hits.length && !state.misconceptionCounts?.[m.id]) return null;
    const lastAt = hits.length ? hits.at(-1).at : null;
    const after = classified.filter((e) => lastAt != null && e.at > lastAt && e.correct && questionMisconceptions(e.question).includes(m.id));
    const resolvedLater = after.some((e) => e.at - lastAt >= DAY);
    const status = after.length >= 3 && resolvedLater ? 'resolved' : after.length >= 2 ? 'improving' : 'active';
    const count = Math.max(hits.length, state.misconceptionCounts?.[m.id] ?? 0);
    return {
      id: m.id,
      label: m.label,
      skills: [...m.skills],
      intervention: m.intervention,
      prerequisiteGap: m.prerequisiteGap ?? null,
      count,
      recentCount: hits.filter((e) => now - e.at <= RECENT_DAYS * DAY).length,
      correctSince: after.length,
      lastAt,
      recurring: count >= 2,
      status,
    };
  }).filter(Boolean).sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || b.recentCount - a.recentCount || b.count - a.count);
}

/** Weekly accuracy on new evidence, and whether it is going up. */
export function growth(pack, state) {
  const buckets = new Map();
  for (const e of classifyHistory(pack, state)) {
    if (e.repeat) continue;
    const start = Math.floor(e.at / WEEK) * WEEK;
    const b = buckets.get(start) ?? { weekStart: start, n: 0, correct: 0 };
    b.n += 1;
    if (e.correct) b.correct += 1;
    buckets.set(start, b);
  }
  const weeks = [...buckets.values()].sort((a, b) => a.weekStart - b.weekStart).map((b) => ({ ...b, accuracy: b.correct / b.n }));
  const solid = weeks.filter((w) => w.n >= 5);
  let change = null;
  if (solid.length >= 2) {
    const d = solid.at(-1).accuracy - solid[0].accuracy;
    change = d >= 0.1 ? 'improving' : d <= -0.1 ? 'declining' : 'steady';
  }
  return { weeks, change, first: solid[0]?.accuracy ?? null, latest: solid.at(-1)?.accuracy ?? null };
}

/**
 * Concepts that need repeated practice, each with the reasons why. A skill is
 * listed only with evidence: several recent wrong answers, a failed or lost
 * recall, an active repeated misconception, or a fading memory.
 */
export function needsRepeatedPractice(pack, state, now = Date.now(), analytics = learningAnalytics(pack, state, now), mistakes = mistakePatterns(pack, state, now)) {
  const out = [];
  for (const a of analytics) {
    const st = state.skills?.[a.id];
    if (!st || !st.attempts) continue;
    const reasons = [];
    if (a.understanding.n >= 4 && a.understanding.accuracy < 0.6) reasons.push(`Right ${a.understanding.correct} of ${a.understanding.n} times while practising.`);
    if (st.recall && st.recall.passed === false) reasons.push(st.recall.lapsed ? 'Was secure before, but a later check was missed.' : 'The delayed recall check was missed.');
    if (a.recall.enough && a.recall.accuracy < 0.6) reasons.push(`Remembered ${a.recall.correct} of ${a.recall.n} times after a gap.`);
    const active = mistakes.filter((m) => m.status === 'active' && m.recurring && m.skills.includes(a.id));
    for (const m of active) reasons.push(`The same mistake keeps coming back: ${m.label}.`);
    if (a.retention.fading) reasons.push('Has not been practised for a while and may be fading.');
    if (reasons.length) out.push({ skill: a.id, name: a.name, p: a.p, reasons, priority: reasons.length + (1 - a.p) });
  }
  return out.sort((x, y) => y.priority - x.priority);
}

/**
 * The full profile. `patterns` are plain-language observations, each with the
 * evidence count, strength and window behind it; there are none until there is
 * enough evidence.
 */
export function learningProfile(pack, state, now = Date.now()) {
  const classified = classifyHistory(pack, state);
  const analytics = learningAnalytics(pack, state, now);
  const mistakes = mistakePatterns(pack, state, now);
  const calibration = calibrationProfile(classified, { now, windowDays: RECENT_DAYS });
  const g = growth(pack, state);
  const days = new Set(classified.map((e) => new Date(e.at).toISOString().slice(0, 10)));

  const total = (k) => analytics.reduce((acc, a) => ({ n: acc.n + a[k].n, correct: acc.correct + a[k].correct }), { n: 0, correct: 0 });
  const overall = Object.fromEntries(['understanding', 'recall', 'application'].map((k) => {
    const t = total(k);
    return [k, { ...t, accuracy: ratio(t.correct, t.n), enough: t.n >= MIN_EVIDENCE }];
  }));

  const patterns = [];
  const add = (key, text, n, extra = {}) => patterns.push({ key, text, evidence: n, strength: evidenceStrength(n, MIN_EVIDENCE), windowDays: RECENT_DAYS, ...extra });
  if (calibration.pattern === 'overconfident') add('overconfident', 'Recently, answers marked "sure" were wrong more often than expected. Pausing to check before choosing "sure" helps.', calibration.n);
  if (calibration.pattern === 'underconfident') add('underconfident', 'Recently, answers marked "not sure" were usually right. You know more than you think.', calibration.n);
  if (calibration.pattern === 'calibrated') add('calibrated', 'Recently, confidence has matched results well.', calibration.n);
  const { understanding: u, recall: r, application: ap } = overall;
  if (u.enough && r.enough && u.accuracy - r.accuracy >= 0.25) add('recall-gap', 'Ideas are often right while practising but harder to remember after a gap. Spaced reviews are the fix.', r.n);
  if (u.enough && ap.enough && u.accuracy - ap.accuracy >= 0.25) add('application-gap', 'Ideas are often right in familiar questions but harder to use in new situations.', ap.n);
  if (ap.enough && ap.accuracy >= 0.8) add('strong-application', 'Usually able to use ideas in new situations.', ap.n);
  for (const m of mistakes.filter((x) => x.recurring && x.status === 'active').slice(0, 2)) add('recurring-mistake', `A mistake that keeps coming back: ${m.label}.`, m.count, { misconception: m.id });
  if (g.change === 'improving') add('improving', 'Accuracy on new questions has gone up over the weeks.', g.weeks.reduce((n, w) => n + w.n, 0));

  return {
    asOf: now,
    evidence: { answers: classified.length, days: days.size, since: classified[0]?.at ?? null },
    overall,
    skills: analytics,
    mistakes,
    needsPractice: needsRepeatedPractice(pack, state, now, analytics, mistakes),
    calibration,
    growth: g,
    patterns: patterns.filter((p) => p.strength !== 'not-enough-evidence'),
  };
}

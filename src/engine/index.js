// The subject-agnostic learning loop:
//   ask → capture answer + confidence → classify error → corrective activity
//   → schedule delayed recall → require transfer before "durable".
//
// Engine state is a plain JSON object (stored per pack in IndexedDB). The
// functions here mutate the state they are given; callers own persistence.

import { checkAnswer } from './answerMatching.js';
import { BKT, guessRate, updateMastery } from './knowledgeTracing.js';
import { calibrate } from './confidenceCalibration.js';
import { scheduleItem } from './reviewScheduler.js';
import { classifyError } from './misconceptionClassifier.js';
import { skillStatus, isDelayedRecall, statusRank, THRESHOLDS } from './masteryRules.js';
import { MINUTE, RECALL_DELAY_MIN } from './reviewScheduler.js';
import { selectNext } from './adaptiveSelector.js';

export { selectNext } from './adaptiveSelector.js';
export { skillStatus, THRESHOLDS, STATUSES, recallAvailableAt } from './masteryRules.js';
// Learning intelligence (read-only views over the state; see docs/engine-contract.md)
export { learningProfile, learningAnalytics, mistakePatterns, needsRepeatedPractice, growth, retentionEstimate } from './learningDNA.js';
export { buildDependencyMap, missingPrerequisites, revisionBeforeAdvancing } from './dependencyMap.js';
export { calibrationProfile } from './confidenceCalibration.js';
export { recommendations } from './recommendations.js';
export { recordActivityResult } from './activities.js';

const HISTORY_LIMIT = 2000;
const TRACE_LIMIT = 120;

export function createState(pack, now = Date.now()) {
  return ensureState(pack, {
    packId: pack.id,
    packVersion: pack.version,
    createdAt: now,
    skills: {},
    items: {},
    pending: null,
    remedial: null,
    lastQuestionId: null,
    misconceptionCounts: {},
    resolvedMisconceptions: {},
    history: [],
    trace: [],
    bookmarks: [],
    cardStatus: {},
  });
}

/** Add state for skills that appeared in a newer pack version. */
export function ensureState(pack, state) {
  for (const s of pack.skills) {
    state.skills[s.id] ??= {
      p: BKT.pInit,
      attempts: 0,
      correct: 0,
      distinctCorrect: [],
      practicedAt: null,
      recallFactor: 1,
      recall: null,
      transfer: null,
      confidentErrors: 0,
      calibration: {},
      lastAt: null,
      lapses: 0,
    };
  }
  state.bookmarks ??= [];
  state.cardStatus ??= {};
  state.packVersion = pack.version;
  return state;
}

export function findQuestion(pack, id) {
  const q = pack.questions.find((x) => x.id === id);
  if (q) return { question: q, isTransfer: false };
  const t = pack.transferQuestions.find((x) => x.id === id);
  return t ? { question: t, isTransfer: true } : null;
}

/** Choose the next activity (see adaptiveSelector.js). */
export function next(pack, state, now = Date.now(), rng = Math.random, opts = {}) {
  return selectNext(pack, state, now, rng, opts);
}

/**
 * Record one answer and return explainable feedback.
 * @param {{ questionId: string, response: string, confidence: 'low'|'medium'|'high', mode?: string, ms?: number }} input
 *   ms = time spent on the question, for the learner's own statistics.
 */
export function submit(pack, state, { questionId, response, confidence, mode = 'practice', ms = null }, now = Date.now()) {
  const found = findQuestion(pack, questionId);
  if (!found) throw new Error(`Unknown question "${questionId}"`);
  const { question: q, isTransfer } = found;
  const { correct, accentNote } = checkAnswer(q, response);
  const calibration = calibrate(correct, confidence);
  const prevItem = state.items[q.id];
  // Answering a question again before its review is due proves nothing new.
  const repeat = !!prevItem && now < prevItem.due;

  const trace = [];
  const statusChanges = [];
  const events = [];

  for (const sid of q.skills) {
    const s = state.skills[sid];
    const before = skillStatus(s).status;
    s.attempts += 1;
    if (correct) s.correct += 1;
    else if (confidence === 'high') s.confidentErrors += 1;
    s.calibration[calibration.category] = (s.calibration[calibration.category] ?? 0) + 1;

    // Forgetting after mastery: a wrong answer a day or more after the skill was
    // last seen, on a skill already recalled, means recall must be shown again.
    const gap = s.lastAt != null ? now - s.lastAt : 0;
    if (!repeat && !correct && !isTransfer && statusRank(before) >= statusRank('recalled') && gap >= RECALL_DELAY_MIN * MINUTE) {
      s.lapses = (s.lapses ?? 0) + 1;
      s.recall = { passed: false, failedAt: now, lapsed: true };
      s.practicedAt = null;
      events.push({ type: 'lapse', skill: sid });
    }
    s.lastAt = now;

    if (repeat) {
      trace.push({ at: now, skill: sid, before: s.p, after: s.p, reason: 'Repeated before it was due, so it adds no new evidence.' });
    } else {
      const delayed = !isTransfer && isDelayedRecall(s, now);
      const u = updateMastery(s.p, correct, { pGuess: guessRate(q) });
      s.p = u.after;
      trace.push({ at: now, skill: sid, before: u.before, after: u.after, reason: u.reason });

      if (correct && !isTransfer && !s.distinctCorrect.includes(q.id)) s.distinctCorrect.push(q.id);

      if (delayed) {
        if (correct) {
          s.recall = { passed: true, at: now, questionId: q.id };
          events.push({ type: 'recall-passed', skill: sid });
        } else {
          s.recall = { passed: false, failedAt: now };
          s.practicedAt = null; // must re-practise before the next delayed check
          events.push({ type: 'recall-failed', skill: sid });
        }
      }

      if (isTransfer) {
        if (correct && s.recall?.passed) {
          s.transfer = { passed: true, at: now, questionId: q.id };
          events.push({ type: 'transfer-passed', skill: sid });
        } else if (!correct) {
          s.transfer = { passed: false, failedAt: now, questionId: q.id };
          events.push({ type: 'transfer-failed', skill: sid });
        }
      }
    }

    const after = skillStatus(s).status;
    if (after === 'practiced' && s.practicedAt == null) {
      s.practicedAt = now;
      s.recallFactor = correct ? calibration.intervalFactor : 1;
    } else if (after === 'practiced' && correct && !repeat) {
      // An unsure correct answer while waiting brings the recall check forward.
      s.recallFactor = Math.min(s.recallFactor ?? 1, calibration.intervalFactor);
    } else if (after === 'learning' && !s.recall?.passed) {
      s.practicedAt = null;
    }
    if (after !== before) statusChanges.push({ skill: sid, from: before, to: after });
  }

  // Schedule the item's next review.
  let schedule = null;
  if (!repeat) {
    schedule = scheduleItem(prevItem, { correct, intervalFactor: calibration.intervalFactor, now });
    state.items[q.id] = {
      box: schedule.box,
      due: schedule.due,
      lastAt: now,
      attempts: (prevItem?.attempts ?? 0) + 1,
      correctCount: (prevItem?.correctCount ?? 0) + (correct ? 1 : 0),
      lastCorrect: correct,
      transfer: isTransfer || undefined,
    };
  }

  // Diagnose and choose the corrective follow-up.
  let diagnosis = null;
  let intervention = null;
  const mainSkill = q.skills[0];
  if (!correct) {
    diagnosis = classifyError(pack, state, q, response);
    if (diagnosis.type === 'misconception') {
      const m = diagnosis.misconception;
      state.misconceptionCounts[m.id] = (state.misconceptionCounts[m.id] ?? 0) + 1;
      intervention = pack.interventions.find((i) => i.id === m.intervention) ?? null;
      if (m.prerequisiteGap && (state.skills[m.prerequisiteGap]?.p ?? 0) < 0.7) {
        state.remedial = { skill: m.prerequisiteGap, forSkill: mainSkill, remaining: 2 };
      }
    } else if (diagnosis.type === 'prerequisite') {
      state.remedial = { skill: diagnosis.skill.id, forSkill: mainSkill, remaining: 2 };
    }
    const tries = state.pending?.skill === mainSkill ? (state.pending.tries ?? 0) + 1 : 0;
    if (tries < 2 && (intervention || calibration.recheckNow)) {
      state.pending = {
        skill: mainSkill,
        misconception: diagnosis.type === 'misconception' ? diagnosis.misconception.id : null,
        excludeIds: [q.id],
        tries,
      };
    } else {
      state.pending = null;
    }
  } else if (mode === 'check' && state.pending) {
    if (state.pending.misconception) {
      const id = state.pending.misconception;
      state.resolvedMisconceptions[id] = (state.resolvedMisconceptions[id] ?? 0) + 1;
      events.push({ type: 'misconception-resolved', misconception: id });
    }
    state.pending = null;
  }
  if (mode === 'remedial' && state.remedial) state.remedial.remaining -= 1;

  state.lastQuestionId = q.id;
  state.history.push({ at: now, questionId: q.id, correct, confidence, mode, misconception: diagnosis?.misconception?.id ?? null, repeat, ms: Number.isFinite(ms) ? Math.round(ms) : null });
  if (state.history.length > HISTORY_LIMIT) state.history.splice(0, state.history.length - HISTORY_LIMIT);
  state.trace.push(...trace);
  if (state.trace.length > TRACE_LIMIT) state.trace.splice(0, state.trace.length - TRACE_LIMIT);

  return {
    correct,
    accentNote,
    repeat,
    question: q,
    isTransfer,
    calibration,
    diagnosis,
    intervention,
    schedule,
    trace,
    statusChanges,
    events,
  };
}

/** Aggregate-only summary a learner can choose to share with a teacher. No answers, no identifiers. */
export function summarizeForTeacher(pack, state, now = Date.now()) {
  const skills = {};
  for (const s of pack.skills) {
    const st = state.skills[s.id];
    skills[s.id] = {
      status: skillStatus(st).status,
      recallReady: st.practicedAt != null && !st.recall?.passed && isDelayedRecall(st, now),
      prerequisiteGap: pack.prerequisites.some((p) => p.skill === s.id && p.requires.some((r) => (state.skills[r]?.p ?? 0) < THRESHOLDS.unlock)) && st.attempts > 0,
    };
  }
  return {
    kind: 'memora-summary',
    schemaVersion: 1,
    packId: pack.id,
    packVersion: pack.version,
    // Day precision only, to avoid fingerprinting a learner by timestamp.
    day: new Date(now).toISOString().slice(0, 10),
    skills,
    misconceptions: { ...state.misconceptionCounts },
    // How many times each was later answered correctly on a fresh question ("fixed"). Optional; added in Memora V2.
    resolved: { ...(state.resolvedMisconceptions ?? {}) },
  };
}

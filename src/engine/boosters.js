// Daily practice sets, high-yield "booster" sets and revision notes.
// All three are derived from the pack and the learner's own state on the
// device: no extra content, no accounts, the same for every pack.

import { mulberry32 } from './simulate.js';
import { dayKey, mistakeIds } from './practiceSets.js';
import { isUnlocked, skillStatus } from './masteryRules.js';

export const DAILY_SIZE = 8;
export const BOOSTER_SIZE = 10;

const allQuestions = (pack) => [...pack.questions, ...pack.transferQuestions];

/** Misconception ids a question can reveal (from its choices or error patterns). */
export function questionMisconceptions(q) {
  const ids = new Set();
  for (const c of q.choices ?? []) if (c.misconception) ids.add(c.misconception);
  for (const p of q.errorPatterns ?? []) if (p.misconception) ids.add(p.misconception);
  return [...ids];
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * High-yield questions for this learner: weakest unlocked skills first, and
 * within them questions that test the misconceptions this learner has shown.
 * Questions already answered correctly and not yet due are left out.
 */
export function boosterIds(pack, state, now, limit = BOOSTER_SIZE) {
  const shown = state.misconceptionCounts ?? {};
  const scored = [];
  for (const q of pack.questions) {
    if (!q.skills.every((s) => isUnlocked(pack, state, s))) continue;
    const it = state.items[q.id];
    if (it?.lastCorrect && it.due > now) continue;
    const weakest = Math.min(...q.skills.map((s) => state.skills[s]?.p ?? 0));
    if (q.skills.every((s) => skillStatus(state.skills[s]).status === 'durable')) continue;
    const mis = questionMisconceptions(q).reduce((n, id) => n + (shown[id] ?? 0), 0);
    // Weakness dominates; shown misconceptions break ties; core difficulty preferred.
    const score = (1 - weakest) * 10 + Math.min(mis, 5) + (q.difficulty === 2 ? 0.5 : 0) + (it?.lastCorrect === false ? 1 : 0);
    scored.push({ id: q.id, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit).map((x) => x.id);
}

/**
 * Today's practice set for one subject. Fixed for the day once made, so the
 * learner sees a stable list to finish: due work first, then recent
 * mistakes, then booster questions, then fresh questions on unlocked skills.
 */
export function dailySet(pack, state, now, size = DAILY_SIZE) {
  const day = dayKey(now);
  const known = new Set(allQuestions(pack).map((q) => q.id));
  if (state.daily?.day === day && state.daily.ids?.length && state.daily.ids.every((id) => known.has(id))) return state.daily;

  const rng = mulberry32(hashString(`${pack.id}:${day}`));
  const picked = [];
  const add = (ids) => {
    for (const id of ids) {
      if (picked.length >= size) return;
      if (!picked.includes(id)) picked.push(id);
    }
  };
  const unlocked = (q) => q.skills.every((s) => isUnlocked(pack, state, s));
  const shuffle = (list) => list.map((x) => [rng(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

  add(pack.questions.filter((q) => unlocked(q) && state.items[q.id] && state.items[q.id].due <= now).map((q) => q.id));
  add(mistakeIds(pack, state).slice(0, Math.ceil(size / 4)));
  add(boosterIds(pack, state, now, Math.ceil(size / 2)));
  add(shuffle(pack.questions.filter((q) => unlocked(q) && !state.items[q.id])).sort((a, b) => a.difficulty - b.difficulty).map((q) => q.id));
  add(shuffle(pack.questions.filter(unlocked)).map((q) => q.id));

  state.daily = { day, ids: picked, createdAt: now };
  return state.daily;
}

/** Which of today's set have been answered today. */
export function dailyProgress(state, daily, now) {
  const day = dayKey(now);
  const done = new Set();
  for (let i = state.history.length - 1; i >= 0; i--) {
    const h = state.history[i];
    if (dayKey(h.at) !== day) break;
    if (daily.ids.includes(h.questionId)) done.add(h.questionId);
  }
  return { done: daily.ids.filter((id) => done.has(id)), total: daily.ids.length };
}

/**
 * Revision notes for a pack: per skill, its idea, the mistakes to avoid
 * (with the fix and a worked example), and one solved question.
 */
export function buildNotes(pack) {
  const ivById = new Map(pack.interventions.map((iv) => [iv.id, iv]));
  return pack.skills.map((skill) => {
    const mistakes = pack.misconceptions
      .filter((m) => m.skills?.includes(skill.id))
      .map((m) => {
        const iv = ivById.get(m.intervention);
        return { id: m.id, label: m.label, description: m.description, fix: iv?.title ?? null, steps: iv?.steps ?? [], example: iv?.workedExample ?? null };
      });
    const solved = pack.questions
      .filter((q) => q.skills.includes(skill.id))
      .sort((a, b) => a.difficulty - b.difficulty)[0];
    const prereqs = (pack.prerequisites ?? []).filter((p) => p.skill === skill.id);
    return {
      id: skill.id,
      name: skill.name,
      description: skill.description ?? '',
      prerequisites: prereqs.map((p) => ({ requires: p.requires, why: p.why })),
      mistakes,
      solved: solved
        ? {
          prompt: solved.prompt,
          answer: solved.kind === 'choice' ? solved.choices.find((c) => c.id === solved.answer)?.text : solved.accept[0],
          explanation: solved.explanation,
        }
        : null,
    };
  });
}

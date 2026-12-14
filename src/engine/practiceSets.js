// Question sets, due work and personal statistics derived from engine state.
// Everything here is computed on the device from the learner's own data.

import { skillStatus, isDelayedRecall, isUnlocked } from './masteryRules.js';

const allQuestions = (pack) => [...pack.questions, ...pack.transferQuestions];

/** Named sets of question ids for focused practice. */
export function questionSets(pack, state) {
  const ids = (list) => list.map((q) => q.id);
  const all = allQuestions(pack);
  const known = new Set(all.map((q) => q.id));
  return {
    beginner: ids(pack.questions.filter((q) => q.difficulty === 1)),
    core: ids(pack.questions.filter((q) => q.difficulty === 2)),
    stretch: ids(pack.questions.filter((q) => q.difficulty === 3)),
    transfer: ids(pack.transferQuestions),
    unattempted: ids(all.filter((q) => !state.items[q.id])),
    mistakes: mistakeIds(pack, state),
    bookmarked: (state.bookmarks ?? []).filter((id) => known.has(id)),
    bySkill: Object.fromEntries(pack.skills.map((s) => [s.id, ids(pack.questions.filter((q) => q.skills.includes(s.id)))])),
  };
}

/** Questions whose most recent answer was wrong, newest first. */
export function mistakeIds(pack, state) {
  return allQuestions(pack)
    .filter((q) => state.items[q.id]?.lastCorrect === false)
    .sort((a, b) => state.items[b.id].lastAt - state.items[a.id].lastAt)
    .map((q) => q.id);
}

export function toggleBookmark(state, id) {
  state.bookmarks ??= [];
  const i = state.bookmarks.indexOf(id);
  if (i >= 0) state.bookmarks.splice(i, 1);
  else state.bookmarks.push(id);
  return i < 0;
}

/** Headline numbers for one subject. */
export function packStats(pack, state) {
  const all = allQuestions(pack);
  const attempted = all.filter((q) => state.items[q.id]).length;
  const everCorrect = all.filter((q) => state.items[q.id]?.correctCount > 0).length;
  const h = state.history;
  const correct = h.filter((x) => x.correct).length;
  const durable = pack.skills.filter((s) => skillStatus(state.skills[s.id]).status === 'durable').length;
  const timed = h.filter((x) => Number.isFinite(x.ms) && x.ms > 0);
  return {
    total: all.length,
    attempted,
    everCorrect,
    answers: h.length,
    accuracy: h.length ? correct / h.length : null,
    avgMs: timed.length ? timed.reduce((a, x) => a + x.ms, 0) / timed.length : null,
    durable,
    skills: pack.skills.length,
  };
}

/** What is waiting for the learner in one subject right now. */
export function dueSummary(pack, state, now) {
  const byId = new Map(pack.questions.map((q) => [q.id, q]));
  let reviews = 0;
  for (const [id, it] of Object.entries(state.items)) {
    const q = byId.get(id);
    if (q && it.due <= now && q.skills.every((s) => isUnlocked(pack, state, s))) reviews += 1;
  }
  const recall = pack.skills.filter((s) => isDelayedRecall(state.skills[s.id], now)).length;
  const transfer = pack.skills.filter((s) => {
    const st = state.skills[s.id];
    return skillStatus(st).status === 'recalled' && !st.transfer?.passed;
  }).length;
  const learning = pack.skills.filter((s) => ['not-started', 'learning'].includes(skillStatus(state.skills[s.id]).status)).length;
  return { reviews, recall, transfer, learning, total: reviews + recall + transfer };
}

/** Local calendar day key (YYYY-MM-DD) for a timestamp. */
export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Answers per day across all subjects: Map(dayKey → { n, correct }). */
export function activityByDay(states) {
  const out = new Map();
  for (const st of states) {
    for (const h of st.history ?? []) {
      const k = dayKey(h.at);
      const v = out.get(k) ?? { n: 0, correct: 0 };
      v.n += 1;
      if (h.correct) v.correct += 1;
      out.set(k, v);
    }
  }
  return out;
}

/** Totals for the 7-day windows ending at `now`, newest first. */
export function weeklyTotals(states, now, weeks = 4) {
  const DAY = 86_400_000;
  const out = Array.from({ length: weeks }, (_, i) => ({ start: now - (i + 1) * 7 * DAY, end: now - i * 7 * DAY, n: 0, correct: 0, ms: 0, timed: 0 }));
  for (const st of states) {
    for (const h of st.history ?? []) {
      const w = out.find((x) => h.at > x.start && h.at <= x.end);
      if (!w) continue;
      w.n += 1;
      if (h.correct) w.correct += 1;
      if (Number.isFinite(h.ms) && h.ms > 0) {
        w.ms += h.ms;
        w.timed += 1;
      }
    }
  }
  return out;
}

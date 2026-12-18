// Student dashboard data: overall progress, what revision is coming up, and
// streaks and achievements. Streaks and achievements are deliberately
// secondary: achievements reward learning milestones (a recall passed, a
// mistake fixed), not volume alone. Pure and read-only.

import { skillStatus, recallAvailableAt, STATUSES, statusRank, isUnlocked } from '../engine/masteryRules.js';
import { activityByDay, dayKey } from '../engine/practiceSets.js';

const DAY = 86_400_000;

/** Status counts and a single progress share (each step up the ladder counts a quarter). */
export function overallProgress(pack, state) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  let score = 0;
  for (const s of pack.skills) {
    const st = skillStatus(state.skills[s.id]).status;
    counts[st] += 1;
    score += statusRank(st) / (STATUSES.length - 1);
  }
  const total = pack.skills.length || 1;
  return { counts, share: score / total, secure: (counts.practiced + counts.recalled + counts.durable) / total, durable: counts.durable / total };
}

/**
 * Revision coming up in the next `days` days, grouped by day: spaced reviews
 * (per skill) and delayed-recall checks. Items already due are grouped as "now".
 * @returns {{ at: number, day: string, now: boolean, reviews: { skill, name, n }[], recall: { skill, name }[] }[]}
 */
export function upcomingRevision(pack, state, now, days = 7) {
  const name = (id) => pack.skills.find((s) => s.id === id)?.name ?? id;
  const until = now + days * DAY;
  const groups = new Map();
  const group = (at) => {
    const isNow = at <= now;
    const key = isNow ? 'now' : dayKey(at);
    if (!groups.has(key)) groups.set(key, { at: isNow ? now : at, day: key, now: isNow, reviews: new Map(), recall: [] });
    const g = groups.get(key);
    g.at = Math.min(g.at, isNow ? now : at);
    return g;
  };
  const byId = new Map(pack.questions.map((q) => [q.id, q]));
  for (const [id, it] of Object.entries(state.items ?? {})) {
    const q = byId.get(id);
    if (!q || it.due == null || it.due > until || !q.skills.every((s) => isUnlocked(pack, state, s))) continue;
    const g = group(it.due);
    const sk = q.skills[0];
    g.reviews.set(sk, (g.reviews.get(sk) ?? 0) + 1);
  }
  for (const s of pack.skills) {
    const st = state.skills[s.id];
    const at = recallAvailableAt(st);
    if (at == null || st.recall?.passed || at > until) continue;
    group(at).recall.push({ skill: s.id, name: s.name });
  }
  return [...groups.values()]
    .map((g) => ({ ...g, reviews: [...g.reviews.entries()].map(([skill, n]) => ({ skill, name: name(skill), n })) }))
    .sort((a, b) => a.at - b.at);
}

/** Consecutive days with at least one answer, ending today (or yesterday, if today has none yet). */
export function streak(states, now) {
  const act = activityByDay(states);
  let d = act.get(dayKey(now))?.n ? now : now - DAY;
  let n = 0;
  while (act.get(dayKey(d))?.n) {
    n += 1;
    d -= DAY;
  }
  const best = (() => {
    const keys = [...act.keys()].sort();
    let run = 0;
    let max = 0;
    let prev = null;
    for (const k of keys) {
      const t = new Date(`${k}T12:00:00`).getTime();
      run = prev != null && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1;
      max = Math.max(max, run);
      prev = t;
    }
    return max;
  })();
  return { current: n, best };
}

export const ACHIEVEMENTS = ['first-step', 'fixed-mistake', 'remembered', 'transferred', 'durable', 'week-streak', 'all-durable'];

/**
 * Learning milestones across all subjects.
 * @param {{ pack: object, state: object }[]} entries
 * @returns {{ id: string, earned: boolean }[]}
 */
export function achievements(entries, now) {
  const states = entries.map((e) => e.state).filter(Boolean);
  const skills = entries.flatMap((e) => (e.state ? e.pack.skills.map((s) => e.state.skills[s.id]).filter(Boolean) : []));
  const st = streak(states, now);
  const earned = {
    'first-step': states.some((s) => s.history?.length),
    'fixed-mistake': states.some((s) => Object.values(s.resolvedMisconceptions ?? {}).some((n) => n > 0)),
    remembered: skills.some((s) => s.recall?.passed),
    transferred: skills.some((s) => s.transfer?.passed),
    durable: skills.some((s) => skillStatus(s).status === 'durable'),
    'week-streak': st.best >= 7,
    'all-durable': entries.some((e) => e.state && e.pack.skills.length && e.pack.skills.every((s) => skillStatus(e.state.skills[s.id]).status === 'durable')),
  };
  return ACHIEVEMENTS.map((id) => ({ id, earned: Boolean(earned[id]) }));
}

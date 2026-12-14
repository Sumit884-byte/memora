// Delayed-recall scheduling: a Leitner-style box per question.

export const MINUTE = 60_000;
export const DAY = 1440 * MINUTE;

/** Base interval for each box, in minutes: 10 min, 1 day, 3 days, 7 days, 16 days. */
export const BOX_INTERVALS_MIN = [10, 1440, 4320, 10080, 23040];

/** Minimum time after a skill is first practised before a recall check counts as "delayed". */
export const RECALL_DELAY_MIN = 1440;

/**
 * Schedule the next review of one item.
 * @param {{ box?: number }|undefined} item previous item state
 * @param {{ correct: boolean, intervalFactor: number, now: number }} r
 * @returns {{ box: number, due: number, intervalMin: number, reason: string }}
 */
export function scheduleItem(item, { correct, intervalFactor, now }) {
  const prevBox = item?.box ?? 0;
  const box = correct ? Math.min(prevBox + 1, BOX_INTERVALS_MIN.length - 1) : 0;
  const base = BOX_INTERVALS_MIN[box];
  const intervalMin = Math.max(5, Math.round(base * (correct ? intervalFactor : 1)));
  const reason = correct
    ? intervalFactor < 1
      ? `Correct, but confidence was lower, so the recall check comes sooner (${fmt(intervalMin)} instead of ${fmt(base)}).`
      : `Correct: next recall check in ${fmt(intervalMin)}.`
    : `Not yet: this question comes back in ${fmt(intervalMin)}.`;
  return { box, due: now + intervalMin * MINUTE, intervalMin, reason };
}

/** Items whose review is due, most overdue first. */
export function dueItems(items, now) {
  return Object.entries(items)
    .filter(([, it]) => it.due != null && it.due <= now)
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id);
}

/** Earliest future due time among items and skill recall checks, or null. */
export function nextDueTime(state, now) {
  let t = Infinity;
  for (const it of Object.values(state.items)) if (it.due > now) t = Math.min(t, it.due);
  for (const s of Object.values(state.skills)) {
    if (s.practicedAt != null && !s.recall?.passed) {
      t = Math.min(t, s.practicedAt + RECALL_DELAY_MIN * MINUTE * (s.recallFactor ?? 1));
    }
  }
  return Number.isFinite(t) ? t : null;
}

export function fmt(min) {
  if (min < 60) return `${min} min`;
  if (min < 1440) return `${Math.round(min / 60)} h`;
  const d = Math.round(min / 1440);
  return `${d} day${d === 1 ? '' : 's'}`;
}

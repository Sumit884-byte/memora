// Aggregate, anonymous teacher insight. Inputs are learner summaries
// (see summarizeForTeacher): skill statuses and misconception counts only.
// No answer histories, names or identifiers are ever involved.

import { STATUSES } from './masteryRules.js';

/** Real (non-synthetic) groups smaller than this are not broken down. */
export const MIN_GROUP_SIZE = 5;

export function aggregate(pack, summaries) {
  const valid = summaries.filter((s) => s?.kind === 'memora-summary' && s.packId === pack.id);
  const n = valid.length;
  const skills = pack.skills.map((sk) => {
    const counts = Object.fromEntries(STATUSES.map((st) => [st, 0]));
    let recallReady = 0;
    let prerequisiteGap = 0;
    for (const s of valid) {
      const v = s.skills?.[sk.id];
      if (!v) continue;
      if (v.status in counts) counts[v.status] += 1;
      if (v.recallReady) recallReady += 1;
      if (v.prerequisiteGap) prerequisiteGap += 1;
    }
    return { id: sk.id, name: sk.name, counts, recallReady, prerequisiteGap };
  });

  const misconceptions = pack.misconceptions.map((m) => {
    let total = 0;
    let learners = 0;
    let open = 0;
    for (const s of valid) {
      const c = s.misconceptions?.[m.id] ?? 0;
      total += c;
      if (c > 0) learners += 1;
      if (c > (s.resolved?.[m.id] ?? 0)) open += 1;
    }
    // open: learners for whom it has not yet been fixed (older summaries without `resolved` count as open)
    return { id: m.id, label: m.label, skills: m.skills, total, learners, open };
  }).sort((a, b) => b.learners - a.learners || b.total - a.total);

  // Reteach suggestions: the most widespread misconceptions, with the
  // pack's own teacher-facing activity. Generated from pack content only.
  const reteach = misconceptions
    .filter((m) => m.learners > 0)
    .slice(0, 3)
    .map((m) => {
      const mis = pack.misconceptions.find((x) => x.id === m.id);
      const iv = pack.interventions.find((i) => i.id === mis.intervention);
      const gapSkill = mis.prerequisiteGap ? pack.skills.find((s) => s.id === mis.prerequisiteGap) : null;
      return {
        misconception: m.label,
        learners: m.learners,
        share: n ? m.learners / n : 0,
        title: iv?.title ?? '',
        activity: iv?.reteach ?? '',
        workedExample: iv?.workedExample ?? null,
        prerequisite: gapSkill?.name ?? null,
      };
    });

  return { n, skills, misconceptions, reteach };
}

// ---- Teacher Insights 2.0 -------------------------------------------------
// Still aggregate-only: everything below works from the same summaries
// (skill statuses, misconception counts, and a day), never from answers.

const SECURE = new Set(['practiced', 'recalled', 'durable']);

/** Monday (UTC) of the week a summary's day falls in, as YYYY-MM-DD. */
export function weekOf(day) {
  const t = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  const dow = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - dow * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Summaries grouped by week, oldest first. If a learner hands in several
 * summaries, each week counts what was handed in that week.
 */
export function byWeek(pack, summaries) {
  const valid = summaries.filter((s) => s?.kind === 'memora-summary' && s.packId === pack.id && typeof s.day === 'string');
  const groups = new Map();
  for (const s of valid) {
    const w = weekOf(s.day);
    if (!w) continue;
    if (!groups.has(w)) groups.set(w, []);
    groups.get(w).push(s);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([week, list]) => ({ week, summaries: list }));
}

/**
 * The summaries that describe the class now: the latest week with enough
 * learners, or all of them when they do not span several weeks.
 */
export function currentSummaries(pack, summaries, minGroup = MIN_GROUP_SIZE) {
  const weeks = byWeek(pack, summaries);
  if (weeks.length <= 1) return summaries;
  const ok = weeks.filter((w) => w.summaries.length >= minGroup);
  return ok.length ? ok.at(-1).summaries : summaries;
}

/**
 * Class-level trend: per week, the share of learner-skill pairs that are
 * secure (practised or better) and durable, and the share of learners with
 * each pack misconception still open (shown and not yet fixed). Weeks with fewer than `minGroup` summaries are
 * withheld (no numbers), so small groups cannot be singled out.
 */
export function classTrends(pack, summaries, { minGroup = MIN_GROUP_SIZE } = {}) {
  const weeks = byWeek(pack, summaries).map(({ week, summaries: list }) => {
    if (list.length < minGroup) return { week, n: list.length, withheld: true };
    let cells = 0;
    let secure = 0;
    let durable = 0;
    for (const s of list) {
      for (const sk of pack.skills) {
        const st = s.skills?.[sk.id]?.status;
        if (!st) continue;
        cells += 1;
        if (SECURE.has(st)) secure += 1;
        if (st === 'durable') durable += 1;
      }
    }
    const open = (s, id) => (s.misconceptions?.[id] ?? 0) > (s.resolved?.[id] ?? 0);
    const misconceptions = Object.fromEntries(pack.misconceptions.map((m) => [m.id, list.filter((s) => open(s, m.id)).length / list.length]));
    const anyOpen = list.filter((s) => pack.misconceptions.some((m) => open(s, m.id))).length / list.length;
    return { week, n: list.length, withheld: false, secure: cells ? secure / cells : 0, durable: cells ? durable / cells : 0, misconceptions, anyOpen };
  });
  const shown = weeks.filter((w) => !w.withheld);
  let change = null;
  if (shown.length >= 2) {
    const d = shown.at(-1).secure - shown[0].secure;
    change = d >= 0.1 ? 'improving' : d <= -0.1 ? 'declining' : 'steady';
  }
  return { weeks, change, first: shown[0] ?? null, latest: shown.at(-1) ?? null };
}

/**
 * Concepts that look commonly misunderstood, and topics to give more class
 * time, ranked. A skill scores for learners who have started it but are not
 * yet secure, for learners with a prerequisite gap, and for learners with an
 * open (not yet fixed) misconception about it.
 * @param {ReturnType<typeof aggregate>} a
 * @returns {{ skill, name, score, notSecure, started, prerequisiteGap, misconceptions: { label, learners }[], reasons: { key, n?, total?, label? }[] }[]}
 */
export function attentionTopics(pack, a, limit = 3) {
  if (!a?.n) return [];
  const out = a.skills.map((sk) => {
    const started = a.n - sk.counts['not-started'];
    const notSecure = sk.counts.learning;
    const mis = a.misconceptions.filter((m) => m.skills.includes(sk.id) && (m.open ?? m.learners) > 0).map((m) => ({ label: m.label, learners: m.open ?? m.learners }));
    const topMis = mis.reduce((x, m) => Math.max(x, m.learners), 0);
    const score = (started ? notSecure / started : 0) + topMis / a.n + (sk.prerequisiteGap / a.n) * 0.5;
    const reasons = [];
    if (started && notSecure / started >= 0.4) reasons.push({ key: 'not-secure', n: notSecure, total: started });
    if (topMis / a.n >= 0.25) reasons.push({ key: 'misconception', n: topMis, total: a.n, label: mis.sort((x, y) => y.learners - x.learners)[0].label });
    if (sk.prerequisiteGap / a.n >= 0.2) reasons.push({ key: 'prerequisite', n: sk.prerequisiteGap, total: a.n });
    return { skill: sk.id, name: sk.name, score, notSecure, started, prerequisiteGap: sk.prerequisiteGap, misconceptions: mis, reasons };
  });
  return out.filter((x) => x.reasons.length).sort((x, y) => y.score - x.score).slice(0, limit);
}

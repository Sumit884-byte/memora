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
    for (const s of valid) {
      const c = s.misconceptions?.[m.id] ?? 0;
      total += c;
      if (c > 0) learners += 1;
    }
    return { id: m.id, label: m.label, skills: m.skills, total, learners };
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

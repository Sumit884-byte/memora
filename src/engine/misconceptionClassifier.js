// Matches a wrong answer to an authored misconception, or to a likely
// missing prerequisite when no authored pattern fits.

import { matchesAny } from './answerMatching.js';
import { THRESHOLDS } from './masteryRules.js';

/**
 * @returns {{ type: 'misconception', misconception: object, evidence: string }
 *         | { type: 'prerequisite', skill: object, evidence: string }
 *         | { type: 'none', evidence: string }}
 */
export function classifyError(pack, state, question, response) {
  const byId = (id) => pack.misconceptions.find((m) => m.id === id);

  if (question.kind === 'choice') {
    const choice = question.choices.find((c) => c.id === response);
    if (choice?.misconception && byId(choice.misconception)) {
      return { type: 'misconception', misconception: byId(choice.misconception), evidence: 'The option you chose is a common pattern of this idea.' };
    }
  } else {
    for (const ep of question.errorPatterns ?? []) {
      if (matchesAny(response, ep.answers, { numeric: !!question.numeric }).match && byId(ep.misconception)) {
        return { type: 'misconception', misconception: byId(ep.misconception), evidence: 'Your answer matches a common pattern of this idea.' };
      }
    }
  }

  // No authored match: look for a weak prerequisite of the question's skills.
  const weak = weakestPrerequisite(pack, state, question.skills);
  if (weak) {
    const skill = pack.skills.find((s) => s.id === weak);
    return { type: 'prerequisite', skill, evidence: `This question builds on "${skill.name}", which still looks shaky.` };
  }
  return { type: 'none', evidence: 'No specific pattern matched; review the explanation.' };
}

/** The lowest-estimate prerequisite (below the unlock threshold) of any of these skills. */
export function weakestPrerequisite(pack, state, skillIds) {
  let best = null;
  let bestP = THRESHOLDS.unlock;
  for (const p of pack.prerequisites) {
    if (!skillIds.includes(p.skill)) continue;
    for (const r of p.requires) {
      const rp = state.skills[r]?.p ?? 0;
      if (rp < bestP) {
        best = r;
        bestP = rp;
      }
    }
  }
  return best;
}

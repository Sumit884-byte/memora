// "Explain my mistake": turns the engine's diagnosis of one wrong answer into
// a student-facing explanation. Pure and read-only; it uses only the pack's
// own content and the learner's local history, so it works offline for any
// subject. See docs/student-features.md.

import { questionMisconceptions } from '../engine/boosters.js';
import { isUnlocked } from '../engine/masteryRules.js';
import { mistakePatterns } from '../engine/learningDNA.js';

export const SIMILAR_LIMIT = 4;

/** The text of the answer the learner gave, as they would recognise it. */
export function answerText(q, response) {
  if (q.kind === 'choice') return q.choices.find((c) => c.id === response)?.text ?? String(response ?? '');
  return String(response ?? '');
}

export function correctText(q) {
  return q.kind === 'choice' ? q.choices.find((c) => c.id === q.answer)?.text ?? '' : q.accept?.[0] ?? '';
}

/**
 * Unlocked questions that test the same misconception (or, with none, the same
 * skills), excluding this one. Unanswered and previously missed questions come
 * first, so the practice is genuinely fresh.
 */
export function similarQuestions(pack, state, q, misconceptionId = null, limit = SIMILAR_LIMIT) {
  const pool = pack.questions.filter((x) => x.id !== q.id && x.skills.every((s) => isUnlocked(pack, state, s)));
  const sameMis = misconceptionId ? pool.filter((x) => questionMisconceptions(x).includes(misconceptionId)) : [];
  const sameSkill = pool.filter((x) => x.skills.some((s) => q.skills.includes(s)));
  const seen = new Set();
  const ranked = [];
  for (const group of [sameMis, sameSkill]) {
    const scored = group.map((x) => {
      const it = state.items?.[x.id];
      const rank = !it ? 0 : it.lastCorrect === false ? 1 : 2;
      return { x, rank: rank + Math.abs((x.difficulty ?? 2) - (q.difficulty ?? 2)) * 0.1 };
    }).sort((a, b) => a.rank - b.rank || a.x.id.localeCompare(b.x.id));
    for (const { x } of scored) {
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      ranked.push(x.id);
    }
  }
  return ranked.slice(0, limit);
}

/**
 * @param {object} fb the result of engine submit() plus { response }
 * @returns {null | {
 *   kind: 'misconception'|'prerequisite'|'general',
 *   yourAnswer: string, correctAnswer: string,
 *   why: string,                    // why this answer is wrong, in the pack's words
 *   label: string|null,             // the misconception or the shaky skill
 *   history: { count: number, recurring: boolean, status: string, correctSince: number } | null,
 *   simpler: string[],              // short steps (the corrective activity, or the hint)
 *   example: string|null,
 *   prerequisite: { id: string, name: string } | null,
 *   similar: string[],              // question ids for "practise similar questions"
 *   check: boolean,                 // the engine has queued a question to check understanding
 * }}
 */
function simplerWay(pack, q, iv) {
  const skill = pack.skills.find((s) => s.id === q.skills[0]);
  const out = [q.hint, skill?.description].filter(Boolean);
  return out.length ? out : (iv?.steps?.slice(0, 3) ?? []);
}

export function explainMistake(pack, state, fb, now = Date.now()) {
  if (!fb || fb.correct) return null;
  const q = fb.question;
  const d = fb.diagnosis ?? { type: 'none' };
  const base = {
    yourAnswer: answerText(q, fb.response),
    correctAnswer: correctText(q),
    check: Boolean(state.pending),
  };

  if (d.type === 'misconception') {
    const m = d.misconception;
    const iv = fb.intervention ?? pack.interventions.find((i) => i.id === m.intervention) ?? null;
    const hist = mistakePatterns(pack, state, now).find((x) => x.id === m.id) ?? null;
    const gap = m.prerequisiteGap ? pack.skills.find((s) => s.id === m.prerequisiteGap) : null;
    return {
      ...base,
      kind: 'misconception',
      why: m.description,
      label: m.label,
      history: hist ? { count: hist.count, recurring: hist.recurring, status: hist.status, correctSince: hist.correctSince } : null,
      // The corrective activity (with its steps and example) is shown beside this, so the
      // simpler explanation is the key idea in plain words: the hint and the skill itself.
      simpler: simplerWay(pack, q, iv),
      example: null,
      prerequisite: gap ? { id: gap.id, name: gap.name } : null,
      similar: similarQuestions(pack, state, q, m.id),
    };
  }
  if (d.type === 'prerequisite') {
    return {
      ...base,
      kind: 'prerequisite',
      why: d.evidence,
      label: d.skill.name,
      history: null,
      simpler: [d.skill.description, q.hint].filter(Boolean),
      example: null,
      prerequisite: { id: d.skill.id, name: d.skill.name },
      similar: similarQuestions(pack, state, q),
    };
  }
  return {
    ...base,
    kind: 'general',
    why: q.explanation,
    label: null,
    history: null,
    simpler: q.hint ? [q.hint] : [],
    example: null,
    prerequisite: null,
    similar: similarQuestions(pack, state, q),
  };
}

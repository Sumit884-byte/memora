// Per-skill mastery estimate using Bayesian Knowledge Tracing (BKT).
//
// This is an explainable, authored-rule estimate for choosing the next
// activity. It is NOT a clinical, diagnostic or validated prediction of
// learning outcomes, and the UI says so.

export const BKT = Object.freeze({
  pInit: 0.2, // chance the skill is already known before any evidence
  pLearn: 0.15, // chance of learning from one attempt plus feedback
  pSlip: 0.1, // chance of a wrong answer despite knowing the skill
  pGuessShort: 0.05, // chance of guessing a typed answer
});

/** Probability of a correct guess for this question. */
export function guessRate(question) {
  if (question.kind === 'choice') return 1 / Math.max(2, question.choices.length);
  return BKT.pGuessShort;
}

/**
 * Update a mastery estimate after one piece of evidence.
 * @param {number} p prior probability the skill is known
 * @param {boolean} correct
 * @param {{ pGuess: number, pSlip?: number, pLearn?: number }} params
 * @returns {{ before: number, after: number, reason: string }}
 */
export function updateMastery(p, correct, { pGuess, pSlip = BKT.pSlip, pLearn = BKT.pLearn }) {
  const known = correct ? p * (1 - pSlip) : p * pSlip;
  const unknown = correct ? (1 - p) * pGuess : (1 - p) * (1 - pGuess);
  const posterior = known / (known + unknown);
  const after = clamp(posterior + (1 - posterior) * pLearn);
  const reason = correct
    ? `Correct answer raises the estimate (a guess would succeed ${pct(pGuess)} of the time).`
    : `Wrong answer lowers the estimate (someone who knows it slips about ${pct(pSlip)} of the time).`;
  return { before: p, after, reason };
}

function clamp(x) {
  return Math.min(0.995, Math.max(0.005, x));
}

function pct(x) {
  return `${Math.round(x * 100)}%`;
}

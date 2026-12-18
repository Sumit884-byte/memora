// Compares stated confidence with performance and adjusts the follow-up.

export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'];

/**
 * @param {boolean} correct
 * @param {'low'|'medium'|'high'} confidence
 * @returns {{ category: string, intervalFactor: number, recheckNow: boolean, messageKey: string }}
 *   intervalFactor scales the next review interval (<1 = earlier recall check).
 *   recheckNow = ask a check question on this skill straight after feedback.
 */
export function calibrate(correct, confidence) {
  if (correct) {
    if (confidence === 'low') {
      return { category: 'underconfident', intervalFactor: 0.5, recheckNow: false, messageKey: 'calib.underconfident' };
    }
    if (confidence === 'medium') {
      return { category: 'calibrated', intervalFactor: 0.8, recheckNow: false, messageKey: 'calib.medium' };
    }
    return { category: 'calibrated', intervalFactor: 1, recheckNow: false, messageKey: 'calib.confident' };
  }
  if (confidence === 'high') {
    return { category: 'overconfident', intervalFactor: 0.25, recheckNow: true, messageKey: 'calib.overconfident' };
  }
  return { category: 'aware-gap', intervalFactor: 0.5, recheckNow: true, messageKey: 'calib.gap' };
}

// ---- Calibration over time ---------------------------------------------
// Compares stated confidence with results across many answers. Confidence
// words are mapped to rough probabilities so a bias can be measured:
// positive bias = more sure than results justify (overconfident).

export const CONFIDENCE_PROB = Object.freeze({ low: 0.35, medium: 0.65, high: 0.9 });
export const CALIBRATION_MIN_EVIDENCE = 8; // answers before any pattern is named
const BIAS_THRESHOLD = 0.15;
const WEEK = 7 * 24 * 60 * 60 * 1000;

/** How much evidence stands behind a pattern. Never a fixed label. */
export function evidenceStrength(n, min = CALIBRATION_MIN_EVIDENCE) {
  if (n < min) return 'not-enough-evidence';
  if (n < min * 2) return 'tentative';
  if (n < min * 5) return 'emerging';
  return 'consistent';
}

function summarize(entries) {
  const byConfidence = Object.fromEntries(CONFIDENCE_LEVELS.map((c) => [c, { n: 0, correct: 0, accuracy: null }]));
  const counts = { calibrated: 0, underconfident: 0, overconfident: 0, 'aware-gap': 0 };
  let prob = 0;
  let correct = 0;
  let brier = 0;
  for (const e of entries) {
    const b = byConfidence[e.confidence];
    b.n += 1;
    if (e.correct) { b.correct += 1; correct += 1; }
    counts[calibrate(e.correct, e.confidence).category] += 1;
    const pr = CONFIDENCE_PROB[e.confidence];
    prob += pr;
    brier += (pr - (e.correct ? 1 : 0)) ** 2;
  }
  for (const b of Object.values(byConfidence)) b.accuracy = b.n ? b.correct / b.n : null;
  const n = entries.length;
  return {
    n,
    counts,
    byConfidence,
    accuracy: n ? correct / n : null,
    meanConfidence: n ? prob / n : null,
    bias: n ? prob / n - correct / n : null,
    brier: n ? brier / n : null,
    overconfidenceRate: byConfidence.high.n ? (byConfidence.high.n - byConfidence.high.correct) / byConfidence.high.n : null,
    underconfidenceRate: byConfidence.low.n ? byConfidence.low.correct / byConfidence.low.n : null,
  };
}

function patternOf(s, min) {
  if (s.n < min) return 'not-enough-evidence';
  if (s.bias > BIAS_THRESHOLD) return 'overconfident';
  if (s.bias < -BIAS_THRESHOLD) return 'underconfident';
  return 'calibrated';
}

/**
 * Calibration across a learner's answer history.
 * @param {{ at: number, correct: boolean, confidence: string }[]} history
 * @param {{ now?: number, windowDays?: number, filter?: (e) => boolean, min?: number }} [opts]
 *   The pattern uses only the last windowDays, so it follows the learner as
 *   they change instead of sticking; the weekly trend uses everything.
 */
export function calibrationProfile(history, { now = Date.now(), windowDays = 30, filter = null, min = CALIBRATION_MIN_EVIDENCE } = {}) {
  const all = (history ?? []).filter((e) => e && CONFIDENCE_LEVELS.includes(e.confidence) && typeof e.correct === 'boolean' && (!filter || filter(e)));
  const recent = all.filter((e) => now - e.at <= windowDays * 24 * 60 * 60 * 1000);
  const s = summarize(recent);

  const buckets = new Map();
  for (const e of all) {
    const start = Math.floor(e.at / WEEK) * WEEK;
    if (!buckets.has(start)) buckets.set(start, []);
    buckets.get(start).push(e);
  }
  const trend = [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([start, list]) => {
    const w = summarize(list);
    return { weekStart: start, n: w.n, accuracy: w.accuracy, bias: w.bias };
  });
  const solid = trend.filter((w) => w.n >= 4);
  let change = null;
  if (solid.length >= 2) {
    const d = Math.abs(solid.at(-1).bias) - Math.abs(solid[0].bias);
    change = d <= -0.1 ? 'improving' : d >= 0.1 ? 'worsening' : 'steady';
  }

  return { ...s, windowDays, pattern: patternOf(s, min), strength: evidenceStrength(s.n, min), trend, change };
}

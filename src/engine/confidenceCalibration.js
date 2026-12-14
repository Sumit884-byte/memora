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

// Answer normalisation and matching for "short" (typed) questions.

/** Lowercase, trim, collapse whitespace, drop surrounding punctuation. Keeps accents. */
export function normalizeText(s) {
  return String(s ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'¿¡.,;:!?()]+|[\s"'.,;:!?()]+$/g, '');
}

/** normalizeText without accents (á → a, ñ → n). */
export function foldAccents(s) {
  return normalizeText(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Parse a number: "3", "-2", "0.75", "3/4", "-3/4", "1 1/2", "1½" is not supported.
 * Returns a float or null.
 */
export function parseNumber(s) {
  let t = String(s ?? '').trim().replace(/−/g, '-').replace(/\s+/g, ' ');
  // "50,000" / "1,234,567" are thousands separators; a single "0,5" is a decimal comma.
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(/,/g, '.');
  let m;
  if ((m = t.match(/^(-?)(\d+) (\d+)\s*\/\s*(\d+)$/))) {
    const den = Number(m[4]);
    if (!den) return null;
    const v = Number(m[2]) + Number(m[3]) / den;
    return m[1] ? -v : v;
  }
  if ((m = t.match(/^(-?\d+)\s*\/\s*(-?\d+)$/))) {
    const den = Number(m[2]);
    return den ? Number(m[1]) / den : null;
  }
  if (/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return Number(t);
  return null;
}

const EPS = 1e-6;

/**
 * Compare a typed response with a list of target answers.
 * @returns {{ match: boolean, accentNote: boolean }}
 *   accentNote = matched only after removing accents.
 */
export function matchesAny(response, targets, { numeric = false } = {}) {
  if (numeric) {
    const v = parseNumber(response);
    if (v != null && targets.some((t) => {
      const tv = parseNumber(t);
      return tv != null && Math.abs(tv - v) < EPS;
    })) return { match: true, accentNote: false };
    // Fall through: allow textual match too (e.g. "none").
  }
  const r = normalizeText(response);
  if (!r) return { match: false, accentNote: false };
  if (targets.some((t) => normalizeText(t) === r)) return { match: true, accentNote: false };
  const rf = foldAccents(response);
  if (targets.some((t) => foldAccents(t) === rf)) return { match: true, accentNote: true };
  return { match: false, accentNote: false };
}

/** Is this response correct for the question? */
export function checkAnswer(question, response) {
  if (question.kind === 'choice') {
    return { correct: response === question.answer, accentNote: false };
  }
  const { match, accentNote } = matchesAny(response, question.accept, { numeric: !!question.numeric });
  return { correct: match, accentNote };
}

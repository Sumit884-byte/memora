// Interactive learning mode: visual activities a learner can explore, then a
// short challenge whose result goes to the engine through
// recordActivityResult(). This file holds the pure logic (models, challenge
// generation, answer checks); the drawings are in src/app/views/Explore.jsx.
//
// Activities attach to a pack by skill id, so any pack that uses the same
// skill ids gets them; packs without matching skills simply show none.
// Prompts are returned as { key, params } so the UI can translate them.

export const ACTIVITIES = [
  { id: 'fraction-strips', subject: 'math', skills: ['fraction-meaning', 'equivalent-fractions'] },
  { id: 'fraction-adder', subject: 'math', skills: ['common-denominator', 'add-subtract-unlike'] },
  { id: 'energy-pyramid', subject: 'science', skills: ['energy-loss'] },
  { id: 'population', subject: 'science', skills: ['predict-changes'] },
];

/** Activities usable with this pack: at least one of their skills is in it. */
export function activitiesFor(pack) {
  const ids = new Set(pack.skills.map((s) => s.id));
  return ACTIVITIES.map((a) => ({ ...a, skills: a.skills.filter((s) => ids.has(s)) })).filter((a) => a.skills.length);
}

export const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
export const lcm = (a, b) => (a / gcd(a, b)) * b;
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

/** Compare a/b with c/d: -1, 0 or 1. */
export function compareFractions(a, b, c, d) {
  return Math.sign(a * d - c * b);
}

/** Add (or subtract) two fractions, simplified. */
export function addFractions(a, b, c, d, sign = 1) {
  const den = lcm(b, d);
  const num = a * (den / b) + sign * c * (den / d);
  const g = gcd(num, den) || 1;
  return { num: num / g, den: den / g, common: den, parts: [a * (den / b), c * (den / d)] };
}

/** Energy reaching each trophic level, producers first. */
export function energyLevels(producer, efficiency, levels = 4) {
  const out = [producer];
  for (let i = 1; i < levels; i++) out.push(out[i - 1] * efficiency);
  return out;
}

/**
 * A toy grass → rabbits → foxes model with the fox count held by the learner.
 * Not a real ecological model: it is tuned only to show the direction of the
 * changes (fewer predators → more prey → less of what the prey eat).
 */
export function populationRun(foxes, seasons = 24) {
  let grass = 800;
  let rabbits = 40;
  const out = [];
  for (let t = 0; t <= seasons; t++) {
    out.push({ t, grass: Math.round(grass), rabbits: Math.round(rabbits) });
    const eaten = 0.0015 * grass * rabbits;
    const dG = 0.5 * grass * (1 - grass / 1000) - eaten;
    const dR = 0.4 * eaten - 0.15 * rabbits - 0.035 * rabbits * foxes;
    grass = Math.max(5, grass + dG);
    rabbits = Math.max(0, rabbits + dR);
  }
  return out;
}

/**
 * A challenge for one activity. kind 'number' takes a typed number (or a/b);
 * kind 'choice' has choice ids.
 * @returns {{ activityId, skill, kind, prompt: { key, params }, answer, choices?: { id, key, params? }[] }}
 */
export function makeChallenge(activityId, rng = Math.random, skills = null) {
  const has = (s) => !skills || skills.includes(s);
  switch (activityId) {
    case 'fraction-strips': {
      if (has('equivalent-fractions') && (!has('fraction-meaning') || rng() < 0.5)) {
        const [a, b] = pick(rng, [[1, 2], [1, 3], [2, 3], [3, 4], [1, 4], [2, 5]]);
        const k = int(rng, 2, Math.floor(12 / b));
        return { activityId, skill: 'equivalent-fractions', kind: 'number', prompt: { key: 'ia.ch.equiv', params: { a, b, d: b * k } }, answer: a * k };
      }
      let a, b, c, d;
      do {
        b = int(rng, 2, 10); d = int(rng, 2, 10);
        a = int(rng, 1, b - 1); c = int(rng, 1, d - 1);
      } while (b === d || compareFractions(a, b, c, d) === 0);
      return {
        activityId, skill: 'fraction-meaning', kind: 'choice',
        prompt: { key: 'ia.ch.compare', params: { a, b, c, d } },
        choices: [{ id: 'first', key: 'ia.ch.first', params: { a, b } }, { id: 'second', key: 'ia.ch.second', params: { c, d } }],
        answer: compareFractions(a, b, c, d) > 0 ? 'first' : 'second',
      };
    }
    case 'fraction-adder': {
      const [b, d] = pick(rng, [[2, 3], [3, 4], [4, 6], [2, 5], [3, 5], [4, 5], [6, 8], [2, 7]]);
      const a = int(rng, 1, b - 1);
      const c = int(rng, 1, d - 1);
      if (has('common-denominator') && (!has('add-subtract-unlike') || rng() < 0.5)) {
        return { activityId, skill: 'common-denominator', kind: 'number', prompt: { key: 'ia.ch.common', params: { b, d } }, answer: lcm(b, d) };
      }
      const s = addFractions(a, b, c, d);
      return { activityId, skill: 'add-subtract-unlike', kind: 'number', prompt: { key: 'ia.ch.add', params: { a, b, c, d } }, answer: `${s.num}/${s.den}` };
    }
    case 'energy-pyramid': {
      const producer = pick(rng, [1000, 2000, 5000, 10000, 20000]);
      const level = int(rng, 2, 3); // primary or secondary consumers
      return { activityId, skill: 'energy-loss', kind: 'number', prompt: { key: `ia.ch.energy${level}`, params: { e: producer } }, answer: energyLevels(producer, 0.1, 4)[level - 1] };
    }
    case 'population': {
      const which = pick(rng, ['rabbits', 'grass']);
      return {
        activityId, skill: 'predict-changes', kind: 'choice',
        prompt: { key: `ia.ch.pop.${which}` },
        choices: ['up', 'down', 'same'].map((id) => ({ id, key: `ia.ch.${id}` })),
        answer: which === 'rabbits' ? 'up' : 'down',
      };
    }
    default:
      throw new Error(`Unknown activity "${activityId}".`);
  }
}

function parseNumber(s) {
  const txt = String(s ?? '').trim().replace(/\s+/g, '').replace(',', '.');
  const frac = txt.match(/^(-?\d+)\/(\d+)$/);
  if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : NaN;
  return txt === '' ? NaN : Number(txt);
}

/** Is this response right? Fractions are compared by value, so 6/8 = 3/4 for a sum. */
export function checkChallenge(ch, response) {
  if (ch.kind === 'choice') return response === ch.answer;
  const got = parseNumber(response);
  if (!Number.isFinite(got)) return false;
  return Math.abs(parseNumber(ch.answer) - got) < 1e-9;
}

/** Past results for an activity, from the engine state (state.activities). */
export function activityStats(state, activityId) {
  const list = (state.activities ?? []).filter((r) => r.activityId === activityId);
  return { attempts: list.length, correct: list.filter((r) => r.correct).length, lastAt: list.at(-1)?.at ?? null };
}

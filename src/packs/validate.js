// Content-pack validator. Pure ES module: runs in the browser (pack import)
// and in Node (scripts/validate-packs.js, tests). Returns a list of
// human-readable problems; an empty list means the pack is usable.

export const SCHEMA_VERSION = 1;

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIGURE_TYPES = new Set(['chain', 'table', 'list', 'passage']);

/**
 * @param {any} pack
 * @param {{ strict?: boolean }} [opts] strict = enforce authoring targets
 *   (question counts etc.), used for shipped packs. Imported packs only need
 *   to be structurally sound.
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function validatePack(pack, opts = {}) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  const warn = (m) => (opts.strict ? errors : warnings).push(m);

  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) {
    return { errors: ['Pack must be a JSON object.'], warnings };
  }
  if (pack.schemaVersion !== SCHEMA_VERSION) err(`schemaVersion must be ${SCHEMA_VERSION}.`);
  for (const f of ['id', 'version', 'subject', 'topic', 'locale', 'description']) {
    if (typeof pack[f] !== 'string' || !pack[f].trim()) err(`"${f}" must be a non-empty string.`);
  }
  if (typeof pack.id === 'string' && !ID_RE.test(pack.id)) err(`id "${pack.id}" must be kebab-case.`);
  for (const f of ['skills', 'prerequisites', 'questions', 'transferQuestions', 'misconceptions', 'interventions', 'accessibilityNotes']) {
    if (!Array.isArray(pack[f])) err(`"${f}" must be an array.`);
  }
  if (errors.length) return { errors, warnings };

  // Skills
  const skillIds = new Set();
  for (const s of pack.skills) {
    if (!s || !ID_RE.test(s.id ?? '')) { err(`Skill id "${s?.id}" must be kebab-case.`); continue; }
    if (skillIds.has(s.id)) err(`Duplicate skill id "${s.id}".`);
    skillIds.add(s.id);
    if (!s.name) err(`Skill "${s.id}" needs a name.`);
  }
  if (pack.skills.length === 0) err('Pack needs at least one skill.');

  // Prerequisites (and cycle check)
  const graph = new Map([...skillIds].map((id) => [id, []]));
  for (const p of pack.prerequisites) {
    if (!skillIds.has(p.skill)) { err(`Prerequisite refers to unknown skill "${p.skill}".`); continue; }
    if (!Array.isArray(p.requires) || !p.requires.length) { err(`Prerequisite for "${p.skill}" needs "requires".`); continue; }
    for (const r of p.requires) {
      if (!skillIds.has(r)) err(`Prerequisite "${p.skill}" requires unknown skill "${r}".`);
      else if (r === p.skill) err(`Skill "${r}" cannot require itself.`);
      else graph.get(p.skill).push(r);
    }
  }
  if (hasCycle(graph)) err('Prerequisites contain a cycle.');

  // Interventions
  const interventionIds = new Set();
  for (const iv of pack.interventions) {
    if (!iv || !ID_RE.test(iv.id ?? '')) { err(`Intervention id "${iv?.id}" must be kebab-case.`); continue; }
    if (interventionIds.has(iv.id)) err(`Duplicate intervention id "${iv.id}".`);
    interventionIds.add(iv.id);
    if (!iv.title) err(`Intervention "${iv.id}" needs a title.`);
    if (!Array.isArray(iv.steps) || iv.steps.length === 0) err(`Intervention "${iv.id}" needs steps.`);
    if (!iv.reteach) err(`Intervention "${iv.id}" needs a teacher-facing "reteach" activity.`);
    if (iv.tryIt) {
      if (!iv.tryIt.prompt || !Array.isArray(iv.tryIt.accept) || !iv.tryIt.accept.length) {
        err(`Intervention "${iv.id}" tryIt needs prompt and accept[].`);
      }
    }
  }

  // Misconceptions
  const miscIds = new Set();
  for (const m of pack.misconceptions) {
    if (!m || !ID_RE.test(m.id ?? '')) { err(`Misconception id "${m?.id}" must be kebab-case.`); continue; }
    if (miscIds.has(m.id)) err(`Duplicate misconception id "${m.id}".`);
    miscIds.add(m.id);
    if (!m.label || !m.description) err(`Misconception "${m.id}" needs label and description.`);
    if (!Array.isArray(m.skills) || !m.skills.length) err(`Misconception "${m.id}" needs skills.`);
    else for (const s of m.skills) if (!skillIds.has(s)) err(`Misconception "${m.id}" refers to unknown skill "${s}".`);
    if (!interventionIds.has(m.intervention)) err(`Misconception "${m.id}" refers to unknown intervention "${m.intervention}".`);
    if (m.prerequisiteGap != null && !skillIds.has(m.prerequisiteGap)) err(`Misconception "${m.id}" prerequisiteGap "${m.prerequisiteGap}" is not a skill.`);
  }

  // Questions
  const qIds = new Set();
  const checkQ = (q, where) => {
    const tag = `${where} "${q?.id}"`;
    if (!q || !ID_RE.test(q.id ?? '')) { err(`${where} id "${q?.id}" must be kebab-case.`); return; }
    if (qIds.has(q.id)) err(`Duplicate question id "${q.id}".`);
    qIds.add(q.id);
    if (!Array.isArray(q.skills) || !q.skills.length) err(`${tag} needs skills.`);
    else for (const s of q.skills) if (!skillIds.has(s)) err(`${tag} refers to unknown skill "${s}".`);
    if (![1, 2, 3].includes(q.difficulty)) err(`${tag} difficulty must be 1, 2 or 3.`);
    if (!q.prompt) err(`${tag} needs a prompt.`);
    if (!q.explanation) err(`${tag} needs an explanation.`);
    if (q.figure) {
      if (!FIGURE_TYPES.has(q.figure.type)) err(`${tag} figure.type must be one of ${[...FIGURE_TYPES].join(', ')}.`);
      if (!q.figure.alt) err(`${tag} figure needs alt text.`);
    }
    if (q.kind === 'choice') {
      if (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 6) { err(`${tag} needs 2–6 choices.`); return; }
      const cids = new Set();
      for (const c of q.choices) {
        if (!c.id || !c.text) err(`${tag} has a choice without id/text.`);
        if (cids.has(c.id)) err(`${tag} has duplicate choice id "${c.id}".`);
        cids.add(c.id);
        if (c.misconception != null && !miscIds.has(c.misconception)) err(`${tag} choice "${c.id}" refers to unknown misconception "${c.misconception}".`);
      }
      if (!cids.has(q.answer)) err(`${tag} answer "${q.answer}" is not a choice id.`);
      const correct = q.choices.find((c) => c.id === q.answer);
      if (correct?.misconception) err(`${tag} correct choice cannot carry a misconception.`);
    } else if (q.kind === 'short') {
      if (!Array.isArray(q.accept) || !q.accept.length) err(`${tag} needs accept[].`);
      for (const ep of q.errorPatterns ?? []) {
        if (!Array.isArray(ep.answers) || !ep.answers.length) err(`${tag} errorPattern needs answers[].`);
        if (!miscIds.has(ep.misconception)) err(`${tag} errorPattern refers to unknown misconception "${ep.misconception}".`);
      }
    } else {
      err(`${tag} kind must be "choice" or "short".`);
    }
  };
  for (const q of pack.questions) checkQ(q, 'Question');
  for (const q of pack.transferQuestions) checkQ(q, 'Transfer question');

  if (pack.translations != null && (typeof pack.translations !== 'object' || Array.isArray(pack.translations))) {
    err('"translations" must be an object keyed by locale.');
  }

  if (pack.cards != null) {
    if (!Array.isArray(pack.cards)) err('"cards" must be an array.');
    else {
      const cardIds = new Set();
      for (const c of pack.cards) {
        if (!c || !ID_RE.test(c.id ?? '')) { err(`Card id "${c?.id}" must be kebab-case.`); continue; }
        if (cardIds.has(c.id)) err(`Duplicate card id "${c.id}".`);
        cardIds.add(c.id);
        if (!skillIds.has(c.skill)) err(`Card "${c.id}" refers to unknown skill "${c.skill}".`);
        if (!c.front || !(typeof c.back === 'string' || (Array.isArray(c.back) && c.back.length))) err(`Card "${c.id}" needs front and back.`);
      }
    }
  }

  // Authoring targets (strict for shipped packs, warnings for imports)
  const nQ = pack.questions.length;
  if (nQ < 20 || nQ > 30) warn(`Pack has ${nQ} questions; target is 20–30.`);
  const nM = pack.misconceptions.length;
  if (nM < 3 || nM > 5) warn(`Pack has ${nM} misconceptions; target is 3–5.`);
  if (pack.transferQuestions.length < 4) warn(`Pack has ${pack.transferQuestions.length} transfer questions; target is at least 4.`);
  for (const s of skillIds) {
    const n = pack.questions.filter((q) => q.skills?.includes(s)).length;
    if (n < 4) warn(`Skill "${s}" has ${n} questions; mastery needs at least 4 distinct items.`);
    if (!pack.transferQuestions.some((q) => q.skills?.includes(s))) warn(`Skill "${s}" has no transfer question.`);
  }
  for (const m of pack.misconceptions) {
    const used = [...pack.questions, ...pack.transferQuestions].some((q) =>
      q.choices?.some((c) => c.misconception === m.id) || q.errorPatterns?.some((e) => e.misconception === m.id));
    if (!used) warn(`Misconception "${m.id}" is never triggered by any answer.`);
  }
  if (!pack.accessibilityNotes.length) warn('Pack should include accessibilityNotes.');

  return { errors, warnings };
}

function hasCycle(graph) {
  const state = new Map();
  const visit = (n) => {
    if (state.get(n) === 1) return true;
    if (state.get(n) === 2) return false;
    state.set(n, 1);
    for (const m of graph.get(n) ?? []) if (visit(m)) return true;
    state.set(n, 2);
    return false;
  };
  for (const n of graph.keys()) if (visit(n)) return true;
  return false;
}

// Knowledge dependency map: a pack's skills as nodes and its prerequisites as
// edges, combined with one learner's state. Works for any pack; nothing here
// knows about a subject. Read-only: never changes the state it is given.

import { THRESHOLDS, skillStatus, statusRank, isUnlocked } from './masteryRules.js';

/** A prerequisite counts as secure when its estimate or its status is high enough. */
export function isSecure(st) {
  if (!st) return false;
  return st.p >= THRESHOLDS.unlock || statusRank(skillStatus(st).status) >= statusRank('practiced');
}

function graph(pack) {
  const ids = pack.skills.map((s) => s.id);
  const known = new Set(ids);
  const requires = new Map(ids.map((id) => [id, []]));
  const requiredBy = new Map(ids.map((id) => [id, []]));
  const edges = [];
  for (const pr of pack.prerequisites ?? []) {
    if (!known.has(pr.skill)) continue;
    for (const r of pr.requires ?? []) {
      if (!known.has(r) || r === pr.skill || requires.get(pr.skill).includes(r)) continue;
      requires.get(pr.skill).push(r);
      requiredBy.get(r).push(pr.skill);
      edges.push({ from: r, to: pr.skill, why: pr.why ?? null });
    }
  }
  return { ids, requires, requiredBy, edges };
}

/** Longest prerequisite chain below each skill (0 = foundation). Cycle-safe. */
function depths(ids, requires) {
  const depth = new Map();
  const visiting = new Set();
  const visit = (id) => {
    if (depth.has(id)) return depth.get(id);
    if (visiting.has(id)) return 0; // validator forbids cycles; never loop if one slips through
    visiting.add(id);
    const d = Math.max(-1, ...requires.get(id).map(visit)) + 1;
    visiting.delete(id);
    depth.set(id, d);
    return d;
  };
  for (const id of ids) visit(id);
  return depth;
}

/**
 * @returns {{
 *   nodes: { id, name, status, p, attempts, unlocked, secure, depth, requires: string[], requiredBy: string[], missing: string[] }[],
 *   edges: { from: string, to: string, why: string|null, satisfied: boolean }[],
 *   order: string[]   // foundations first; a valid learning order
 * }}
 */
export function buildDependencyMap(pack, state) {
  const { ids, requires, requiredBy, edges } = graph(pack);
  const depth = depths(ids, requires);
  const st = (id) => state?.skills?.[id];
  const nodes = pack.skills.map((s) => {
    const sk = st(s.id);
    return {
      id: s.id,
      name: s.name,
      status: skillStatus(sk).status,
      p: sk?.p ?? 0,
      attempts: sk?.attempts ?? 0,
      unlocked: state ? isUnlocked(pack, state, s.id) : requires.get(s.id).length === 0,
      secure: isSecure(sk),
      depth: depth.get(s.id),
      requires: [...requires.get(s.id)],
      requiredBy: [...requiredBy.get(s.id)],
      missing: requires.get(s.id).filter((r) => !isSecure(st(r))),
    };
  });
  const order = [...ids].sort((a, b) => depth.get(a) - depth.get(b) || ids.indexOf(a) - ids.indexOf(b));
  return {
    nodes,
    edges: edges.map((e) => ({ ...e, satisfied: isSecure(st(e.from)) })),
    order,
  };
}

/**
 * Every prerequisite below a skill, at any distance, that is not yet secure.
 * Most foundational first, so revising in this order never builds on a gap.
 * @returns {{ id, name, p, status, distance: number, via: string }[]}
 */
export function missingPrerequisites(pack, state, skillId) {
  const { ids, requires } = graph(pack);
  if (!requires.has(skillId)) return [];
  const depth = depths(ids, requires);
  const found = new Map();
  const queue = requires.get(skillId).map((r) => ({ id: r, distance: 1, via: skillId }));
  while (queue.length) {
    const { id, distance, via } = queue.shift();
    if (found.has(id)) continue;
    found.set(id, { distance, via });
    for (const r of requires.get(id)) queue.push({ id: r, distance: distance + 1, via: id });
  }
  return [...found.entries()]
    .filter(([id]) => !isSecure(state?.skills?.[id]))
    .map(([id, { distance, via }]) => {
      const sk = state?.skills?.[id];
      return { id, name: pack.skills.find((s) => s.id === id).name, p: sk?.p ?? 0, status: skillStatus(sk).status, distance, via };
    })
    .sort((a, b) => depth.get(a.id) - depth.get(b.id) || a.p - b.p);
}

/** A started skill that is not going well: several tries and a low estimate. */
export function isStruggling(st) {
  return !!st && st.attempts >= 3 && st.p < 0.45;
}

/**
 * Concepts to revise before advancing: weak prerequisites of skills that are
 * locked, or that the learner has started and is struggling with. Grouped by
 * the prerequisite, most foundational first.
 * @returns {{ skill: string, name: string, p: number, blocks: string[], reason: string }[]}
 */
export function revisionBeforeAdvancing(pack, state) {
  const map = buildDependencyMap(pack, state);
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const out = new Map();
  for (const n of map.nodes) {
    const st = state?.skills?.[n.id];
    // Being locked is normal progress for a skill not reached yet. Revision is
    // only suggested with evidence of trouble: the skill was tried while its
    // foundations were weak, or it is going badly.
    const stuck = isStruggling(st) || (!n.unlocked && (st?.attempts ?? 0) > 0);
    if (!stuck || statusRank(n.status) >= statusRank('practiced')) continue;
    for (const m of missingPrerequisites(pack, state, n.id)) {
      if (!out.has(m.id)) out.set(m.id, { skill: m.id, name: m.name, p: m.p, depth: byId.get(m.id).depth, blocks: [] });
      out.get(m.id).blocks.push(n.id);
    }
  }
  const name = (id) => byId.get(id).name;
  return [...out.values()]
    .sort((a, b) => a.depth - b.depth || a.p - b.p)
    .map(({ depth, ...r }) => ({
      ...r,
      reason: `"${r.name}" is not secure yet, and ${r.blocks.map((b) => `"${name(b)}"`).join(', ')} build${r.blocks.length === 1 ? 's' : ''} on it.`,
    }));
}

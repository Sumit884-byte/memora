// Revision cards. A pack may author its own `cards`; otherwise they are
// generated from the pack's skills, misconceptions and corrective activities,
// so every subject gets them without extra authoring.

export function buildCards(pack) {
  if (Array.isArray(pack.cards) && pack.cards.length) {
    return pack.cards.map((c) => ({
      id: `card-${c.id}`,
      kind: 'note',
      skill: c.skill,
      front: c.front,
      back: Array.isArray(c.back) ? c.back : [c.back],
      example: c.example ?? null,
    }));
  }
  const cards = [];
  for (const s of pack.skills) {
    const related = pack.misconceptions.filter((m) => m.skills.includes(s.id));
    const example = related
      .map((m) => pack.interventions.find((i) => i.id === m.intervention)?.workedExample)
      .find(Boolean) ?? null;
    const why = pack.prerequisites.filter((p) => p.skill === s.id && p.why).map((p) => p.why);
    cards.push({ id: `skill-${s.id}`, kind: 'skill', skill: s.id, front: s.name, back: [s.description, ...why].filter(Boolean), example });
  }
  for (const m of pack.misconceptions) {
    const iv = pack.interventions.find((i) => i.id === m.intervention);
    cards.push({
      id: `mis-${m.id}`,
      kind: 'mistake',
      skill: m.skills[0],
      front: m.label,
      back: [m.description, ...(iv?.steps.slice(-2) ?? [])],
      example: iv?.workedExample ?? null,
    });
  }
  return cards;
}

/** 'unseen' | 'revise' | 'got' */
export function cardStatus(state, id) {
  return state.cardStatus?.[id] ?? 'unseen';
}

export function setCardStatus(state, id, status) {
  state.cardStatus ??= {};
  state.cardStatus[id] = status;
}

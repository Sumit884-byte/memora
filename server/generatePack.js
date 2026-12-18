// Server-side content-pack generator. Runs only on the server (a Vercel
// function in production, scripts/serve.js locally) so the Fireworks API key
// never reaches the browser. The result is checked with the same validator the
// app uses for imported packs, and the model gets one chance to fix problems.

import { validatePack, SCHEMA_VERSION } from '../src/packs/validate.js';

const ENDPOINT = 'https://api.fireworks.ai/inference/v1/chat/completions';
const DEFAULT_MODEL = 'auto'; // the Fireworks router; override with FIREWORKS_MODEL

export const LIMITS = { subject: 60, topic: 120, level: 40, notes: 400 };

const SHAPE = `Return ONE JSON object with exactly these fields:
{
  "subject": string, "topic": string, "level": string, "locale": "<locale>",
  "description": string (1-2 sentences: what the learner will be able to do),
  "skills": [{ "id": kebab-case, "name": string, "description": string }]  (3-4 skills, ordered from basic to advanced),
  "prerequisites": [{ "skill": skill id, "requires": [earlier skill ids], "why": string }]  (no cycles; the first skill has none),
  "misconceptions": [{ "id": kebab-case, "label": short string, "description": string,
                       "skills": [skill ids], "intervention": intervention id, "prerequisiteGap": skill id or null }]  (3-5),
  "interventions": [{ "id": kebab-case starting "i-", "title": string, "steps": [3-5 short strings],
                      "workedExample": string, "tryIt": { "prompt": string, "accept": [accepted answers] },
                      "reteach": string (a short activity a teacher can run with a small group) }]  (one per misconception),
  "questions": [ ...20-24 questions... ],
  "transferQuestions": [ ...4-6 questions that apply a skill in an unfamiliar context, each with "context": string ... ],
  "accessibilityNotes": [2-3 strings]
}
A question is either
  { "id": kebab-case, "skills": [skill id], "difficulty": 1|2|3, "kind": "choice", "prompt": string,
    "choices": [{ "id": "a", "text": string, "misconception": misconception id (only on wrong choices that show that misconception) }],
    "answer": choice id, "explanation": string, "hint": string }
or
  { "id": kebab-case, "skills": [skill id], "difficulty": 1|2|3, "kind": "short", "prompt": string (say what form to type),
    "accept": [every acceptable answer, lowercase, short], "errorPatterns": [{ "answers": [wrong answers], "misconception": id }],
    "explanation": string, "hint": string }`;

const RULES = `Rules:
- Every skill has at least 4 questions and at least 1 transfer question. Spread difficulty 1, 2 and 3.
- Mostly "choice" questions with 3-4 choices; about a quarter "short" questions whose answer is one word or number.
- Every misconception is triggered by at least one wrong choice or error pattern. The correct choice never carries a misconception.
- All ids are unique, lowercase kebab-case. Question ids look like "<short-topic>-01".
- Facts must be accurate and age-appropriate for the level. Explanations say why the answer is right, in plain words.
- Work out every answer before writing it, and check any arithmetic twice. "accept" lists only correct answers (spelling and unit variants of the one right answer); wrong answers belong only in "errorPatterns".
- No question depends on a picture, colour, or layout: describe everything in words.
- Write all learner-facing text in the locale's language.
- Output JSON only, no markdown.`;

export function cleanInput(body) {
  const s = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const input = {
    subject: s(body?.subject, LIMITS.subject),
    topic: s(body?.topic, LIMITS.topic),
    level: s(body?.level, LIMITS.level),
    notes: s(body?.notes, LIMITS.notes),
    locale: /^[a-z]{2}(-[A-Z]{2})?$/.test(body?.locale ?? '') ? body.locale : 'en',
  };
  if (!input.subject || !input.topic) return { error: 'Subject and topic are required.' };
  return { input };
}

const kebab = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'pack';

/** Fill in fields the model need not decide, and drop null optionals the validator rejects. */
export function normalize(raw, input) {
  const p = { ...raw };
  p.schemaVersion = SCHEMA_VERSION;
  p.id = `ai-${kebab(input.topic)}-${Date.now().toString(36).slice(-5)}`;
  p.version = '1.0.0';
  p.locale = input.locale;
  p.subject ||= input.subject;
  p.topic ||= input.topic;
  if (input.level) p.level ||= input.level;
  for (const f of ['skills', 'prerequisites', 'questions', 'transferQuestions', 'misconceptions', 'interventions', 'accessibilityNotes']) {
    if (!Array.isArray(p[f])) p[f] = [];
  }
  p.prerequisites = p.prerequisites.filter((x) => Array.isArray(x?.requires) && x.requires.length);
  for (const m of p.misconceptions) if (m && (m.prerequisiteGap === null || m.prerequisiteGap === '')) delete m.prerequisiteGap;
  for (const q of [...p.questions, ...p.transferQuestions]) {
    if (!q) continue;
    if (typeof q.difficulty === 'string') q.difficulty = Number(q.difficulty);
    for (const c of q.choices ?? []) if (c && (c.misconception === null || c.misconception === '')) delete c.misconception;
    // Models tend to put the right answer first: shuffle, then relabel a, b, c…
    if (q.kind === 'choice' && Array.isArray(q.choices) && q.choices.every((c) => c?.id)) {
      const right = q.choices.find((c) => c.id === q.answer);
      q.choices = q.choices.map((c) => [Math.random(), c]).sort((x, y) => x[0] - y[0]).map(([, c], i) => ({ ...c, id: 'abcdef'[i] ?? `c${i}` }));
      if (right) q.answer = q.choices.find((c) => c.text === right.text && c.misconception === right.misconception)?.id ?? q.answer;
    }
    if (q.kind === 'short') {
      q.accept = (q.accept ?? []).map(String);
      q.errorPatterns = (q.errorPatterns ?? []).filter((e) => e?.misconception && Array.isArray(e.answers) && e.answers.length);
      if (!q.errorPatterns.length) delete q.errorPatterns;
    }
  }
  p.generatedBy = { tool: 'Memora AI pack builder', model: process.env.FIREWORKS_MODEL || DEFAULT_MODEL, at: new Date().toISOString() };
  p.accessibilityNotes = [...p.accessibilityNotes, 'This pack was drafted by an AI model. A teacher should review it before using it with learners.'];
  return p;
}

async function chat(apiKey, messages, signal) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    signal,
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.FIREWORKS_MODEL || DEFAULT_MODEL,
      messages,
      response_format: { type: 'json_object' },
      temperature: 0.4,
      // The router can pick a reasoning model; unlimited "thinking" used up the whole
      // budget and cut the pack off. Low effort keeps some care and leaves room for the pack.
      reasoning_effort: process.env.FIREWORKS_REASONING || 'low',
      max_tokens: 32000,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw Object.assign(new Error(`The AI service returned ${res.status}.`), { status: 502, detail: text.slice(0, 300) });
  }
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content ?? '';
  if (data.choices?.[0]?.finish_reason === 'length') {
    throw Object.assign(new Error('The AI draft was too long and got cut off. Try a narrower topic.'), { status: 502 });
  }
  const json = content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1);
  try {
    return { text: content, obj: JSON.parse(json) };
  } catch {
    throw Object.assign(new Error('The AI service returned something that is not a pack.'), { status: 502 });
  }
}

/**
 * @param {{subject:string, topic:string, level:string, notes:string, locale:string}} input
 * @returns {Promise<{ pack: object, warnings: string[] }>}
 */
export async function generatePack(input, { apiKey, timeoutMs = 280_000 } = {}) {
  if (!apiKey) throw Object.assign(new Error('AI pack builder is not configured on this server.'), { status: 503 });
  const signal = AbortSignal.timeout(timeoutMs);
  const messages = [
    { role: 'system', content: `You write content packs for Memora, an adaptive learning app. A pack teaches one topic as a few skills, with practice questions whose wrong answers reveal specific misconceptions, and a short re-teaching intervention for each misconception.\n\n${SHAPE.replace('<locale>', input.locale)}\n\n${RULES}` },
    { role: 'user', content: `Subject: ${input.subject}\nTopic: ${input.topic}\nLevel: ${input.level || 'general'}\nLanguage/locale: ${input.locale}${input.notes ? `\nTeacher notes: ${input.notes}` : ''}` },
  ];

  let { text, obj } = await chat(apiKey, messages, signal);
  let pack = normalize(obj, input);
  let { errors, warnings } = validatePack(pack);

  if (errors.length) {
    messages.push({ role: 'assistant', content: text });
    messages.push({ role: 'user', content: `The pack has these problems:\n- ${errors.slice(0, 30).join('\n- ')}\nReturn the whole corrected JSON object.` });
    ({ obj } = await chat(apiKey, messages, signal));
    pack = normalize(obj, input);
    ({ errors, warnings } = validatePack(pack));
  }
  if (errors.length) {
    throw Object.assign(new Error('The AI draft did not pass validation. Try again or narrow the topic.'), { status: 422, errors: errors.slice(0, 10) });
  }
  return { pack, warnings };
}

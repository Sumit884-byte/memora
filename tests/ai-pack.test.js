// The optional AI pack builder (server side), with the AI service faked:
// no network and no key are needed to run these.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanInput, normalize, generatePack } from '../server/generatePack.js';
import { handleGenerate } from '../server/handler.js';
import { validatePack } from '../src/packs/validate.js';

const fractions = JSON.parse(readFileSync(new URL('../public/packs/math-fractions.json', import.meta.url)));
const input = { subject: 'Physics', topic: "Newton's laws", level: 'Grades 8-9', notes: '', locale: 'en' };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; delete process.env.FIREWORKS_API_KEY; });

/** Fake the AI service: each call returns the next reply; records request bodies. */
function fakeAI(replies) {
  const sent = [];
  globalThis.fetch = async (url, opts) => {
    sent.push(JSON.parse(opts.body));
    const r = replies[Math.min(sent.length - 1, replies.length - 1)];
    return new Response(JSON.stringify({ choices: [{ finish_reason: r.finish ?? 'stop', message: { content: r.content } }] }), { status: r.status ?? 200 });
  };
  return sent;
}

// A model-like draft: the fractions pack with its housekeeping fields removed.
function draft() {
  const { schemaVersion, id, version, locale, translations, ...rest } = structuredClone(fractions);
  return rest;
}

test('input is trimmed, capped and checked', () => {
  assert.deepEqual(cleanInput({ subject: '  Physics ', topic: 'Forces' }).input, { subject: 'Physics', topic: 'Forces', level: '', notes: '', locale: 'en' });
  assert.ok(cleanInput({ subject: 'Physics' }).error);
  assert.ok(cleanInput(null).error);
  assert.equal(cleanInput({ subject: 'a', topic: 'b', locale: 'not a locale' }).input.locale, 'en');
  assert.equal(cleanInput({ subject: 'a', topic: 'x'.repeat(5000) }).input.topic.length < 5000, true);
});

test('normalise gives a valid pack, marks it as an AI draft, and shuffles choices without breaking answers', () => {
  const raw = draft();
  const p = normalize(raw, input);
  assert.deepEqual(validatePack(p).errors, []);
  assert.match(p.id, /^ai-newton-s-laws-/);
  assert.equal(p.locale, 'en');
  assert.ok(p.generatedBy?.tool);
  assert.ok(p.accessibilityNotes.some((n) => /AI model/.test(n)));
  for (const q of p.questions.filter((x) => x.kind === 'choice')) {
    const orig = raw.questions.find((x) => x.id === q.id);
    const correctText = orig.choices.find((c) => c.id === orig.answer).text;
    assert.equal(q.choices.find((c) => c.id === q.answer).text, correctText, 'the answer follows its choice');
  }
});

test('the request limits reasoning so the pack is not cut off', async () => {
  const sent = fakeAI([{ content: JSON.stringify(draft()) }]);
  const { pack } = await generatePack(input, { apiKey: 'test' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].reasoning_effort, 'low');
  assert.ok(sent[0].max_tokens >= 24000);
  assert.equal(sent[0].response_format.type, 'json_object');
  assert.equal(pack.subject, fractions.subject);
});

test('a cut-off draft gives a clear error instead of a parse failure', async () => {
  fakeAI([{ content: '{"subject": "Physics", "skills": [', finish: 'length' }]);
  await assert.rejects(generatePack(input, { apiKey: 'test' }), /cut off/);
});

test('a reply that is not JSON is reported; an invalid pack gets one repair round', async () => {
  fakeAI([{ content: 'Sorry, I cannot help.' }]);
  await assert.rejects(generatePack(input, { apiKey: 'test' }), /not a pack/);

  const broken = draft();
  broken.questions[0].skills = ['no-such-skill'];
  const sent = fakeAI([{ content: JSON.stringify(broken) }, { content: JSON.stringify(draft()) }]);
  const { pack } = await generatePack(input, { apiKey: 'test' });
  assert.equal(sent.length, 2, 'asked once to repair');
  assert.deepEqual(validatePack(pack).errors, []);
});

test('the HTTP handler: availability, same-origin only, input errors, no key', async () => {
  assert.deepEqual((await handleGenerate({ method: 'GET', headers: {} })).json, { available: false });
  process.env.FIREWORKS_API_KEY = 'test';
  assert.deepEqual((await handleGenerate({ method: 'GET', headers: {} })).json, { available: true });
  assert.equal((await handleGenerate({ method: 'PUT', headers: {} })).status, 405);
  const cross = await handleGenerate({ method: 'POST', headers: { origin: 'https://evil.example', host: 'memora.app' }, body: { subject: 'a', topic: 'b' }, ip: '1' });
  assert.equal(cross.status, 403);
  const bad = await handleGenerate({ method: 'POST', headers: { origin: 'https://memora.app', host: 'memora.app' }, body: '{"subject":""}', ip: '2' });
  assert.equal(bad.status, 400);
  fakeAI([{ content: JSON.stringify(draft()) }]);
  const ok = await handleGenerate({ method: 'POST', headers: { origin: 'https://memora.app', host: 'memora.app' }, body: { subject: 'Physics', topic: 'Forces' }, ip: '3' });
  assert.equal(ok.status, 200);
  assert.deepEqual(validatePack(ok.json.pack).errors, []);
  delete process.env.FIREWORKS_API_KEY;
  const off = await handleGenerate({ method: 'POST', headers: {}, body: { subject: 'a', topic: 'b' }, ip: '4' });
  assert.equal(off.status, 503);
});

test('the handler rate-limits each address', async () => {
  process.env.FIREWORKS_API_KEY = 'test';
  fakeAI([{ content: JSON.stringify(draft()) }]);
  const call = () => handleGenerate({ method: 'POST', headers: {}, body: { subject: 'Physics', topic: 'Forces' }, ip: 'rate-test' });
  const statuses = [];
  for (let i = 0; i < 7; i++) statuses.push((await call()).status);
  assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200]);
  assert.equal(statuses[5], 429);
});

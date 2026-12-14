import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchesAny, parseNumber } from '../src/engine/answerMatching.js';
import { validatePack } from '../src/packs/validate.js';

const music = JSON.parse(readFileSync(new URL('./fixtures/music-pack.json', import.meta.url)));

test('numbers, fractions and mixed numbers parse', () => {
  assert.equal(parseNumber('3/4'), 0.75);
  assert.equal(parseNumber('1 1/2'), 1.5);
  assert.equal(parseNumber('-2'), -2);
  assert.equal(parseNumber('0,5'), 0.5);
  assert.equal(parseNumber('50,000'), 50000);
  assert.equal(parseNumber('1,234.5'), 1234.5);
  assert.equal(parseNumber('−3/4'), -0.75);
  assert.equal(parseNumber('abc'), null);
  assert.equal(parseNumber('1/0'), null);
});

test('numeric answers match by value', () => {
  assert.equal(matchesAny('22/24', ['11/12'], { numeric: true }).match, true);
  assert.equal(matchesAny('5/6', ['11/12'], { numeric: true }).match, false);
});

test('text answers ignore case, spacing and punctuation; accents are accepted but noted', () => {
  assert.deepEqual(matchesAny('  The Cat. ', ['the cat']), { match: true, accentNote: false });
  assert.deepEqual(matchesAny('esta', ['está']), { match: true, accentNote: true });
  assert.deepEqual(matchesAny('está', ['está']), { match: true, accentNote: false });
  assert.equal(matchesAny('', ['x']).match, false);
});

test('validator accepts the fixture and reports authoring targets as warnings', () => {
  const { errors, warnings } = validatePack(music);
  assert.deepEqual(errors, []);
  assert.ok(warnings.length > 0);
  assert.ok(validatePack(music, { strict: true }).errors.length > 0);
});

test('validator catches broken references and prerequisite cycles', () => {
  const bad = structuredClone(music);
  bad.prerequisites.push({ skill: 'note-values', requires: ['bar-math'] });
  bad.questions[0].choices[0].misconception = 'nope';
  bad.questions[1].answer = 'z';
  bad.misconceptions[0].intervention = 'missing';
  bad.questions[2].figure = { type: 'chain', items: ['a'] };
  const { errors } = validatePack(bad);
  assert.ok(errors.some((e) => e.includes('cycle')));
  assert.ok(errors.some((e) => e.includes('unknown misconception "nope"')));
  assert.ok(errors.some((e) => e.includes('is not a choice id')));
  assert.ok(errors.some((e) => e.includes('unknown intervention')));
  assert.ok(errors.some((e) => e.includes('alt text')));
});

test('validator rejects non-objects', () => {
  assert.ok(validatePack(null).errors.length);
  assert.ok(validatePack([]).errors.length);
});

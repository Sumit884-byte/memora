import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  encodeSummaryQR,
  decodeSummaryQR,
  encodeAssignmentQR,
  decodeAssignmentQR,
  encodePackToQRChunks,
  parsePackQRChunk,
  assemblePackFromChunks,
  detectQRType,
} from '../src/engine/qrCodec.js';
import { runBenchmark } from '../src/engine/benchmark.js';
import { hashPin, verifyPin, dbNameForProfile, DEFAULT_PROFILE_ID } from '../src/storage/profiles.js';

const samplePack = JSON.parse(fs.readFileSync('public/packs/math-fractions.json', 'utf8'));

test('summary QR round-trips cleanly and rejects tampered CRC', () => {
  const summary = {
    kind: 'memora-summary',
    schemaVersion: 1,
    packId: samplePack.id,
    packVersion: samplePack.version,
    day: '2026-12-18',
    skills: { [samplePack.skills[0].id]: { status: 'recalled', recallReady: false, prerequisiteGap: false } },
    misconceptions: {},
  };
  const encoded = encodeSummaryQR(summary);
  assert.equal(detectQRType(encoded), 'summary');
  const decoded = decodeSummaryQR(encoded);
  assert.equal(decoded.packId, samplePack.id);
  assert.equal(decoded.day, '2026-12-18');

  const tampered = encoded.slice(0, -2) + (encoded.endsWith('AA') ? 'BB' : 'AA');
  assert.throws(() => decodeSummaryQR(tampered), /checksum/i);
});

test('assignment QR round-trips skills, due date, and settings', () => {
  const asg = {
    id: 'asg-1',
    title: 'Fractions check',
    packId: samplePack.id,
    skills: [samplePack.skills[0].id],
    dueDate: '2026-12-25',
    questionCount: 8,
    timedMinutes: 10,
    requireConfidence: true,
    passThreshold: 80,
  };
  const encoded = encodeAssignmentQR(asg);
  assert.equal(detectQRType(encoded), 'assignment');
  const decoded = decodeAssignmentQR(encoded);
  assert.equal(decoded.title, 'Fractions check');
  assert.equal(decoded.questionCount, 8);
  assert.equal(decoded.dueDate, '2026-12-25');
  assert.deepEqual(decoded.skills, asg.skills);
});

test('multi-part pack QR reassembles out-of-order frames and verifies checksum', () => {
  const chunks = encodePackToQRChunks(samplePack, 600);
  assert.ok(chunks.length > 2);
  const reversed = new Map();
  for (const ch of [...chunks].reverse()) {
    const parsed = parsePackQRChunk(ch.frameText);
    assert.equal(detectQRType(ch.frameText), 'pack');
    reversed.set(parsed.index, parsed);
  }
  const rebuilt = assemblePackFromChunks(reversed);
  assert.equal(rebuilt.id, samplePack.id);
  assert.equal(rebuilt.questions.length, samplePack.questions.length);
});

test('profile PIN hashing isolates salts and rejects wrong PINs', async () => {
  assert.equal(dbNameForProfile(DEFAULT_PROFILE_ID), 'memora');
  assert.equal(dbNameForProfile('asha-1'), 'memora-learner-asha-1');

  const { hash, salt } = await hashPin('4829');
  const profile = { id: 'asha-1', pinHash: hash, pinSalt: salt };
  assert.equal(await verifyPin(profile, '4829'), true);
  assert.equal(await verifyPin(profile, '1111'), false);
  assert.equal(await verifyPin({ id: 'open', pinHash: null, pinSalt: null }, ''), true);
});

test('benchmark runs deterministically across adaptive, fixed, and random strategies', () => {
  const r1 = runBenchmark(samplePack, { learners: 16, days: 12, perSession: 8, seed: 42 });
  const r2 = runBenchmark(samplePack, { learners: 16, days: 12, perSession: 8, seed: 42 });
  assert.deepEqual(r1.strategies, r2.strategies);
  assert.equal(r1.strategies.length, 3);
  const [adaptive, fixed, random] = r1.strategies;
  assert.ok(adaptive.durableMasteryPerMin > fixed.durableMasteryPerMin);
  assert.ok(adaptive.durableMasteryPerMin > random.durableMasteryPerMin);
  assert.ok(adaptive.forgettingCaughtPct >= 0 && adaptive.forgettingCaughtPct <= 100);
});

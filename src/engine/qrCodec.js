// Offline CRC-16 verified QR payload codecs for Memora.
// Supports:
//   1. Anonymous teacher summary  (MS1:<crc>:<base64url>)
//   2. Teacher assignment packet  (MA1:<crc>:<base64url>)
//   3. Multi-part content pack    (MP1|<index>|<total>|<packId>|<crc>|<chunk>)
// Works identically in browsers and Node.js (zero DOM dependencies).

export function crc16Hex(input) {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function encodeBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(b64) {
  if (typeof Buffer !== 'undefined') {
    return new TextDecoder().decode(Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
  }
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(pad));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** Encode an aggregate-only Memora summary (no learner IDs or raw answers). */
export function encodeSummaryQR(summary) {
  if (!summary || summary.kind !== 'memora-summary' || typeof summary.packId !== 'string') {
    throw new Error('Expected a valid memora-summary object.');
  }
  const clean = {
    kind: 'memora-summary',
    schemaVersion: summary.schemaVersion ?? 1,
    packId: summary.packId,
    packVersion: summary.packVersion ?? '1.0.0',
    day: summary.day,
    skills: summary.skills ?? {},
    misconceptions: summary.misconceptions ?? {},
    ...(summary.resolved && typeof summary.resolved === 'object' ? { resolved: summary.resolved } : {}),
  };
  const b64 = encodeBase64Url(JSON.stringify(clean));
  return `MS1:${crc16Hex(b64)}:${b64}`;
}

/** Decode and verify an anonymous Memora summary QR payload. */
export function decodeSummaryQR(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed.startsWith('MS1:')) {
    throw new Error('Not a valid Memora summary QR code (expected MS1 prefix).');
  }
  const parts = trimmed.split(':');
  if (parts.length !== 3) throw new Error('Malformed summary QR code.');
  const [, crc, b64] = parts;
  if (crc16Hex(b64) !== crc) {
    throw new Error('Summary QR checksum failed. Re-scan in clearer lighting.');
  }
  const parsed = JSON.parse(decodeBase64Url(b64));
  if (parsed?.kind !== 'memora-summary' || typeof parsed.packId !== 'string' || typeof parsed.skills !== 'object') {
    throw new Error('Summary QR payload is missing required fields.');
  }
  return parsed;
}

/** Encode a teacher assignment (skills, due date, test settings) into a single QR code. */
export function encodeAssignmentQR(assignment) {
  if (!assignment || !assignment.packId || !Array.isArray(assignment.skills)) {
    throw new Error('Assignment requires a packId and skills list.');
  }
  const compact = {
    k: 'memora-assignment',
    v: 1,
    i: assignment.id || `asg-${assignment.packId.slice(0, 6)}-${Date.now().toString(36)}`,
    t: String(assignment.title ?? 'Practice assignment').slice(0, 80),
    p: assignment.packId,
    s: assignment.skills,
    d: assignment.dueDate,
    q: Number(assignment.questionCount ?? 6),
    m: Number(assignment.timedMinutes ?? 0),
    c: assignment.requireConfidence === false ? 0 : 1,
    g: Number(assignment.passThreshold ?? 75),
    n: String(assignment.note ?? '').slice(0, 120),
  };
  const b64 = encodeBase64Url(JSON.stringify(compact));
  return `MA1:${crc16Hex(b64)}:${b64}`;
}

/** Decode and verify a teacher assignment QR payload. */
export function decodeAssignmentQR(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed.startsWith('MA1:')) {
    throw new Error('Not a valid Memora assignment QR code (expected MA1 prefix).');
  }
  const parts = trimmed.split(':');
  if (parts.length !== 3) throw new Error('Malformed assignment QR code.');
  const [, crc, b64] = parts;
  if (crc16Hex(b64) !== crc) {
    throw new Error('Assignment QR checksum failed.');
  }
  const c = JSON.parse(decodeBase64Url(b64));
  if (c?.k !== 'memora-assignment' || !c.p || !Array.isArray(c.s)) {
    throw new Error('Assignment QR payload is incomplete.');
  }
  return {
    kind: 'memora-assignment',
    schemaVersion: 1,
    id: c.i,
    title: c.t,
    packId: c.p,
    skills: c.s,
    dueDate: c.d,
    questionCount: c.q || 6,
    timedMinutes: c.m || 0,
    requireConfidence: c.c !== 0,
    passThreshold: c.g || 75,
    note: c.n || '',
  };
}

/** Split a content pack JSON into self-verifying QR frame strings for animated/stepped sharing. */
export function encodePackToQRChunks(pack, chunkSize = 420) {
  if (!pack || !pack.id) throw new Error('Pack must include an id.');
  const safeSize = Math.max(160, Math.min(900, Math.floor(chunkSize)));
  const b64 = encodeBase64Url(JSON.stringify(pack));
  const fullCrc = crc16Hex(b64);
  const total = Math.max(1, Math.ceil(b64.length / safeSize));
  const chunks = [];
  for (let i = 0; i < total; i++) {
    const data = b64.slice(i * safeSize, (i + 1) * safeSize);
    chunks.push({
      index: i + 1,
      total,
      packId: pack.id,
      fullCrc,
      data,
      frameText: `MP1|${i + 1}|${total}|${pack.id}|${fullCrc}|${data}`,
    });
  }
  return chunks;
}

/** Parse one MP1 QR frame string. */
export function parsePackQRChunk(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed.startsWith('MP1|')) {
    throw new Error('Not a Memora pack QR frame (expected MP1 prefix).');
  }
  const parts = trimmed.split('|');
  if (parts.length < 6) throw new Error('Incomplete pack QR frame.');
  const index = Number(parts[1]);
  const total = Number(parts[2]);
  const packId = parts[3];
  const fullCrc = parts[4];
  const data = parts.slice(5).join('|');
  if (!index || !total || index < 1 || index > total || !packId || !fullCrc || !data) {
    throw new Error('Malformed pack QR frame metadata.');
  }
  return { index, total, packId, fullCrc, data, frameText: trimmed };
}

/** Reassemble a pack from collected chunks (order-independent) and verify full CRC-16. */
export function assemblePackFromChunks(chunkMap) {
  const first = chunkMap.values().next().value;
  if (!first) throw new Error('No pack frames received yet.');
  if (chunkMap.size < first.total) {
    throw new Error(`Missing frames: received ${chunkMap.size} of ${first.total}.`);
  }
  let b64 = '';
  for (let i = 1; i <= first.total; i++) {
    const part = chunkMap.get(i);
    if (!part) throw new Error(`Missing frame ${i} of ${first.total}.`);
    b64 += part.data;
  }
  if (crc16Hex(b64) !== first.fullCrc) {
    throw new Error('Pack checksum mismatch after reassembly. Re-scan frames and try again.');
  }
  const pack = JSON.parse(decodeBase64Url(b64));
  if (!pack?.id || !Array.isArray(pack.skills) || !Array.isArray(pack.questions)) {
    throw new Error('Reassembled pack JSON is invalid.');
  }
  return pack;
}

export function detectQRType(raw) {
  const t = String(raw ?? '').trim();
  if (t.startsWith('MS1:')) return 'summary';
  if (t.startsWith('MA1:')) return 'assignment';
  if (t.startsWith('MP1|')) return 'pack';
  return 'unknown';
}

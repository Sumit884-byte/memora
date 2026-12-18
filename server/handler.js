// HTTP handler for POST /api/generate-pack, shared by the Vercel function
// (api/generate-pack.js) and the local server (scripts/serve.js).

import { cleanInput, generatePack } from './generatePack.js';

const WINDOW_MS = 60 * 60 * 1000;
const PER_WINDOW = Number(process.env.AI_PACKS_PER_HOUR) || 5;
const hits = new Map(); // ip -> timestamps; per server instance, a light brake not a quota

function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= PER_WINDOW) return true;
  list.push(now);
  hits.set(ip, list);
  return false;
}

export function apiKey() {
  return process.env.FIREWORKS_API_KEY || process.env.firework_api_key || '';
}

/**
 * @param {{ method: string, headers: Record<string,string|undefined>, body: any, ip: string }} req
 * @returns {Promise<{ status: number, json: object }>}
 */
export async function handleGenerate({ method, headers, body, ip }) {
  if (method === 'GET') return { status: 200, json: { available: Boolean(apiKey()) } };
  if (method !== 'POST') return { status: 405, json: { error: 'Use POST.' } };

  // Only the app itself may call this: a browser on another site sends its own Origin.
  const origin = headers.origin;
  if (origin && headers.host && new URL(origin).host !== headers.host) {
    return { status: 403, json: { error: 'Cross-site requests are not allowed.' } };
  }
  if (!apiKey()) return { status: 503, json: { error: 'The AI pack builder is not set up on this server.' } };

  const { input, error } = cleanInput(typeof body === 'string' ? safeParse(body) : body);
  if (error) return { status: 400, json: { error } };
  if (limited(ip || 'unknown')) {
    return { status: 429, json: { error: `You can create ${PER_WINDOW} packs an hour. Try again later.` } };
  }

  try {
    const { pack, warnings } = await generatePack(input, { apiKey: apiKey() });
    return { status: 200, json: { pack, warnings } };
  } catch (e) {
    if (e.detail) console.error('generate-pack:', e.message, e.detail);
    else console.error('generate-pack:', e);
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    return {
      status: timedOut ? 504 : e.status || 500,
      json: { error: timedOut ? 'The AI service took too long. Try a narrower topic.' : e.message || 'Something went wrong.', errors: e.errors },
    };
  }
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}

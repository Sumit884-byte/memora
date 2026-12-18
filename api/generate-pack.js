// Vercel serverless function: POST /api/generate-pack. The Fireworks key is read
// from the FIREWORKS_API_KEY environment variable and stays on the server.

import { handleGenerate } from '../server/handler.js';

export const config = { maxDuration: 300 };

export default async function handler(req, res) {
  const ip = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket?.remoteAddress;
  const { status, json } = await handleGenerate({ method: req.method, headers: req.headers, body: req.body, ip });
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(json);
}

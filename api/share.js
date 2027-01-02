// Dashboards shared by link, and comparisons of them.
//
//   GET  /api/share?id=…           Opens a dashboard: its JSON, `type` included.
//   GET  /api/share?comparison=…   Opens a comparison: { name, shareIds, expiresAt }.
//   POST /api/share                Shares a dashboard, sent as the same JSON (gzipped
//                                  if the browser can) in an octet-stream, or saves
//                                  a comparison, sent as { name, shareIds }.
//                                  Answers { id, expiresAt }.

import { Buffer } from 'node:buffer';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createBrotliDecompress, gunzip } from 'node:zlib';
import { isFromThisSite } from './_lib/auth/guards.js';
import { getDb } from './_lib/db/client.js';
import { countUse, tryAgainText, visitorKey } from './_lib/rateLimits.js';
import { createComparison, createShare, openComparison, openShare, ShareError } from './_lib/shares.js';

// Many NHS organisations share one network address, so these are generous.
const OPENING = { limit: 600, seconds: 60 * 60 };
const SHARING = { limit: 100, seconds: 24 * 60 * 60 };

const MAX_UNPACKED = 40 * 1024 * 1024;

async function checkLimit(db, key, rule) {
  const { allowed, retryAfter } = await countUse(db, key, rule);
  if (!allowed) throw new ShareError(`Rate limit exceeded. Please try again ${tryAgainText(retryAfter)}.`, 429);
}

async function unpack(body) {
  const gzipped = body[0] === 0x1f && body[1] === 0x8b;
  if (!gzipped) return body;
  return promisify(gunzip)(body, { maxOutputLength: MAX_UNPACKED })
    .catch(() => { throw new ShareError('There is no dashboard here to share.'); });
}

/** Dashboards are held compressed. Every browser accepts that; a few tools do not. */
function sendDashboard(req, res, content) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (/\bbr\b/.test(req.headers['accept-encoding'] || '')) {
    res.setHeader('Content-Encoding', 'br');
    return res.end(content);
  }
  return pipeline(Readable.from([content]), createBrotliDecompress(), res);
}

const METHODS = {
  async GET(db, req, res) {
    await checkLimit(db, `open-share:${visitorKey(req)}`, OPENING);
    const { id, comparison } = req.query;
    return comparison
      ? res.status(200).json(await openComparison(db, String(comparison)))
      : sendDashboard(req, res, await openShare(db, String(id)));
  },

  async POST(db, req, res) {
    if (!isFromThisSite(req)) throw new ShareError('This request did not come from CAIP.', 403);
    await checkLimit(db, `share:${visitorKey(req)}`, SHARING);
    return res.status(200).json(Buffer.isBuffer(req.body)
      ? await createShare(db, await unpack(req.body))
      : await createComparison(db, req.body || {}));
  },
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!Object.hasOwn(METHODS, req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    return await METHODS[req.method](getDb(), req, res);
  } catch (error) {
    if (error instanceof ShareError) return res.status(error.status).json({ error: error.message });
    console.error('A shared dashboard failed:', error);
    return res.status(503).json({ error: 'Something went wrong on our side. Please try again in a moment.' });
  }
}

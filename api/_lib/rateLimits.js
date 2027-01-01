// Shared limits on how often something may happen, counted in the database so
// every server sees the same number.

import { keyedHash } from './serverSecret.js';

/**
 * Count one use of `key` and say whether it is still within its limit.
 * The count starts again `seconds` after its first use.
 */
export async function countUse(db, key, { limit, seconds }) {
  const { rows: [row] } = await db.query(`
    INSERT INTO app.rate_limits AS held (key, count, resets_at)
    VALUES ($1, 1, now() + make_interval(secs => $2))
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN held.resets_at <= now() THEN 1 ELSE held.count + 1 END,
      resets_at = CASE WHEN held.resets_at <= now() THEN excluded.resets_at ELSE held.resets_at END
    RETURNING count, ceil(extract(epoch FROM resets_at - now()))::integer AS retry_after
  `, [key, seconds]);
  return { allowed: row.count <= limit, count: row.count, retryAfter: Math.max(1, row.retry_after) };
}

/** A stand-in for the visitor's network address that cannot be turned back into it. */
export function visitorKey(req) {
  const forwarded = req.headers?.['x-real-ip'] || req.headers?.['x-forwarded-for'] || '';
  const address = String(forwarded).split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
  return keyedHash('visitor', address).slice(0, 32);
}

/** "in 5 minutes", for telling someone when to try again. */
export function tryAgainText(seconds) {
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `in ${hours} hour${hours === 1 ? '' : 's'}`;
}

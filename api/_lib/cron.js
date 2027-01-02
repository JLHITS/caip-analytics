// The scheduled jobs in vercel.json are ordinary addresses, so they check who is
// calling. Vercel sends CRON_SECRET with each one.

import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import process from 'node:process';

export function isFromCron(req, secret = process.env.CRON_SECRET) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(String(req.headers.authorization || ''));
  return Boolean(secret) && actual.length === expected.length && timingSafeEqual(actual, expected);
}

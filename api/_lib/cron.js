// The scheduled jobs in vercel.json are ordinary addresses, so they check who is
// calling. Vercel sends CRON_SECRET with each one.

import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import process from 'node:process';
import { clearFault, noteFault, noteTrouble } from './health/faults.js';

/** Every job, by the name administrators know it by. */
export const JOBS = Object.freeze({
  'data-release': 'The national data check',
  analyses: 'The monthly CAIP Analyses',
  health: 'The health check',
  clinical: 'Clinical guidance checks',
});

export function isFromCron(req, secret = process.env.CRON_SECRET) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(String(req.headers.authorization || ''));
  return Boolean(secret) && actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * The handler for a job. `work(req)` returns what it did, or `{ idle: true }` if
 * nothing was due. If it fails twice running, administrators hear about it from
 * the next health check.
 */
export const scheduledJob = (id, work) => async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!isFromCron(req)) return res.status(401).json({ error: 'This address is for the scheduler only.' });
  try {
    const result = await work(req);
    if (!result.idle) console.log(`${JOBS[id]}:`, JSON.stringify(result));
    await clearFault(`job:${id}`);
    return res.status(200).json(result);
  } catch (error) {
    console.error(`${JOBS[id]} failed:`, error);
    if (await noteFault(`job:${id}`, error.message) > 1) await noteTrouble();
    return res.status(500).json({ error: 'The job failed. It will be tried again.' });
  }
};

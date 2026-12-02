import process from 'node:process';
import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { createCaipScheduler } from './_lib/caipScheduler.js';

// Vercel cron entry point for the monthly scheduled CAIP Analyses (see the
// `crons` entry in vercel.json). Each call submits queued jobs, collects
// finished OpenAI responses and emails them. With nothing running it only
// reads one query and returns.
//
// When CRON_SECRET is set, Vercel sends it as a bearer token and any other
// caller is refused. Without it the tick is still safe to call: it only moves
// along work an administrator has already started.

function authorised(req, secret) {
  if (!secret) return true;
  const header = String(req.headers?.authorization || '');
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createSchedulerTickHandler({ scheduler = null, env = process.env, logger = console } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!authorised(req, env.CRON_SECRET)) return res.status(401).json({ error: 'Unauthorised.' });

    try {
      const result = await (scheduler || createCaipScheduler({ env, logger })).advance({ budgetMs: 240_000 });
      if (!result.idle) logger.info?.('CAIP scheduler tick.', JSON.stringify(result));
      return res.status(200).json(result);
    } catch (error) {
      logger.error('CAIP scheduler tick failed:', error);
      return res.status(500).json({ error: 'Scheduler tick failed.' });
    }
  };
}

export default createSchedulerTickHandler();

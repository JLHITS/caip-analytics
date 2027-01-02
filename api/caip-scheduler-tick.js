// Moves a monthly run of CAIP Analyses along. Vercel calls it every 15 minutes
// (see `crons` in vercel.json). Without a CRON_SECRET anyone may call it, which is
// harmless, because it only does what is due.
//
// For most of the month there is nothing to do, and the shared cache knows that,
// so the database is left to sleep.

import process from 'node:process';
import { createCaipScheduler, isRunInProgress } from './_lib/caipScheduler.js';
import { isFromCron } from './_lib/cron.js';

export function createSchedulerTickHandler({ scheduler = createCaipScheduler() } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (process.env.CRON_SECRET && !isFromCron(req)) return res.status(401).json({ error: 'Unauthorised.' });
    try {
      if (!(await isRunInProgress())) return res.status(200).json({ idle: true });
      const progress = await scheduler.advance();
      console.log('Monthly analyses:', JSON.stringify(progress));
      return res.status(200).json(progress);
    } catch (error) {
      console.error('The monthly analyses could not be checked:', error);
      return res.status(500).json({ error: 'The monthly analyses could not be checked.' });
    }
  };
}

export default createSchedulerTickHandler();

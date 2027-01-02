// GET /api/data-release-tick  Called every ten minutes by Vercel (see `crons` in
// vercel.json). Watches for the next month of national data and brings it in.

import { isFromCron } from './_lib/cron.js';
import { getDb } from './_lib/db/client.js';
import { runScheduledCheck } from './_lib/releases/watch.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!isFromCron(req)) return res.status(401).json({ error: 'This address is for the scheduler only.' });
  try {
    const result = await runScheduledCheck(getDb());
    if (!result.idle) console.log('National data check:', JSON.stringify(result));
    return res.status(200).json(result);
  } catch (error) {
    console.error('The national data check failed:', error);
    return res.status(500).json({ error: 'The check failed. It will be tried again.' });
  }
}

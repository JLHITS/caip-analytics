// GET /api/data-release-tick  Called every ten minutes by Vercel (see `crons` in
// vercel.json). Watches for the next month of national data and brings it in.

import { scheduledJob } from './_lib/cron.js';
import { getDb } from './_lib/db/client.js';
import { runScheduledCheck } from './_lib/releases/watch.js';

export default scheduledJob('data-release', () => runScheduledCheck(getDb()));

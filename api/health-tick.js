// GET /api/health-tick  Called every half hour by Vercel (see `crons` in
// vercel.json). Checks the database, and emails administrators about any risk.

import { scheduledJob } from './_lib/cron.js';
import { getDb } from './_lib/db/client.js';
import { runScheduledHealthCheck } from './_lib/health/monitor.js';

export default scheduledJob('health', () => runScheduledHealthCheck(getDb()));

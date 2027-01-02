// Moves a monthly run of CAIP Analyses along. Vercel calls it every 15 minutes
// (see `crons` in vercel.json).
//
// For most of the month there is nothing to do, and the shared cache knows that,
// so the database is left to sleep.

import { createCaipScheduler, isRunInProgress } from './_lib/caipScheduler.js';
import { scheduledJob } from './_lib/cron.js';

export const createSchedulerTickHandler = ({ scheduler = createCaipScheduler() } = {}) => scheduledJob(
  'analyses',
  async () => (await isRunInProgress() ? scheduler.advance() : { idle: true }),
);

export default createSchedulerTickHandler();

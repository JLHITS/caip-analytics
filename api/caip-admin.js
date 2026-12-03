import process from 'node:process';
import { requireAdmin } from './_lib/requireAdmin.js';
import { getAdminDb } from './_lib/firebaseAdmin.js';
import { cancelSubscription } from './_lib/caipScheduleStore.js';
import { MAX_POPULAR_PRACTICES, SchedulerError, createCaipScheduler } from './_lib/caipScheduler.js';
import { getCaipAiConfig } from './_lib/openaiBackground.js';

// Administrator controls for CAIP Analyses and the monthly scheduled runs.
//
//   GET  ?view=config                       the AI model and settings in force
//   GET  ?view=cached-months                the cached analyses month by month
//   GET                                     everything the Monthly CAIP Runs tab shows
//   POST { action: 'archive-month', month } move one month's cached analyses into history
//   POST { action: 'delete-month', month }  delete one month's cached analyses ('' for those without a month)
//   POST { action: 'start-run', month, force, popularCount }   confirm a data refresh and queue the runs
//   POST { action: 'advance' }              run one scheduler tick now
//   POST { action: 'cancel-run', runId }
//   POST { action: 'remove-subscription', subscriptionId }

const RUN_ID = /^\d{4}-\d{2}-[a-z0-9]{4,16}$/;
const SUBSCRIPTION_ID = /^[a-f0-9]{40}$/;
const MONTH = /^[A-Z][a-z]+ \d{4}$/;

export function createCaipAdminHandler({
  authenticate = requireAdmin,
  scheduler = null,
  getDb = getAdminDb,
  env = process.env,
  now = Date.now,
  logger = console,
} = {}) {
  const getScheduler = () => scheduler || createCaipScheduler({ getDb, env, logger });

  return async function handler(req, res) {
    const admin = await authenticate(req, res);
    if (!admin) return;
    res.setHeader('Cache-Control', 'private, no-store');
    const triggeredBy = admin.email || admin.uid || 'admin';

    try {
      if (req.method === 'GET') {
        if (req.query?.view === 'config') return res.status(200).json({ config: getCaipAiConfig(env) });
        if (req.query?.view === 'cached-months') return res.status(200).json(await getScheduler().summariseCachedMonths());
        return res.status(200).json(await getScheduler().getOverview());
      }

      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.' });
      }

      const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {};
      switch (body.action) {
        case 'start-run': {
          if (body.month !== undefined && !MONTH.test(String(body.month))) {
            return res.status(400).json({ error: 'month must look like "October 2026".' });
          }
          const popularCount = body.popularCount === undefined ? 0 : Number(body.popularCount);
          if (!Number.isInteger(popularCount) || popularCount < 0 || popularCount > MAX_POPULAR_PRACTICES) {
            return res.status(400).json({ error: `popularCount must be a whole number from 0 to ${MAX_POPULAR_PRACTICES}.` });
          }
          const run = await getScheduler().startRun({ month: body.month, triggeredBy, force: body.force === true, popularCount });
          logger.info?.('CAIP monthly run started by an administrator.', { runId: run.runId, triggeredBy });
          return res.status(200).json({ run });
        }
        case 'archive-month':
        case 'delete-month': {
          const month = typeof body.month === 'string' ? body.month : null;
          const allowed = body.action === 'delete-month' ? month === '' || MONTH.test(month || '') : MONTH.test(month || '');
          if (!allowed) return res.status(400).json({ error: 'month must look like "September 2026".' });
          const scheduler = getScheduler();
          const result = body.action === 'archive-month'
            ? await scheduler.archiveCachedMonth({ month, by: triggeredBy })
            : await scheduler.deleteCachedMonth({ month, by: triggeredBy });
          return res.status(200).json({ result });
        }
        case 'advance':
          return res.status(200).json({ result: await getScheduler().advance({ budgetMs: 240_000 }) });
        case 'cancel-run': {
          if (!RUN_ID.test(String(body.runId || ''))) return res.status(400).json({ error: 'A valid runId is required.' });
          return res.status(200).json({ result: await getScheduler().cancelRun(body.runId, { by: triggeredBy }) });
        }
        case 'remove-subscription': {
          if (!SUBSCRIPTION_ID.test(String(body.subscriptionId || ''))) {
            return res.status(400).json({ error: 'A valid subscriptionId is required.' });
          }
          const result = await cancelSubscription(getDb(), { subscriptionId: body.subscriptionId, now: now() });
          if (!result.ok) return res.status(404).json({ error: 'That subscription no longer exists.' });
          return res.status(200).json({ result });
        }
        default:
          return res.status(400).json({ error: 'Unknown action.' });
      }
    } catch (error) {
      if (error instanceof SchedulerError) return res.status(error.status).json({ error: error.message, code: error.code });
      logger.error('CAIP admin request failed:', error);
      return res.status(500).json({ error: error.message || 'The request failed.' });
    }
  };
}

export default createCaipAdminHandler();

// CAIP Analyses in the admin portal.
//
//   GET  /api/caip-admin?view=analyses   the AI settings and every saved analysis
//   GET  /api/caip-admin?view=runs       the monthly runs, and who receives them
//   POST /api/caip-admin { action, … }   see ACTIONS below

import process from 'node:process';
import { recordAction } from './_lib/auditLog.js';
import { requireAdmin } from './_lib/auth/guards.js';
import {
  ENTITY_CODE_PATTERN,
  analysesByMonth,
  archiveAnalyses,
  countAnalyses,
  deleteAnalysis,
  deleteEveryAnalysis,
  deleteMonth,
  listAnalyses,
  monthDate,
} from './_lib/caipAnalyses.js';
import { fillInEvidence } from './_lib/caipAnalysisEvidence.js';
import { refreshAnalysisIndex } from './_lib/caipAnalysisIndex.js';
import { loadLatestDataMonth } from './_lib/caipNationalData.js';
import { jobsInFull, lastPrepared, runsInFull } from './_lib/caipRunStore.js';
import { cancelSubscription, listActiveSubscriptions } from './_lib/caipScheduleStore.js';
import { MAX_POPULAR_PRACTICES, SchedulerError, createCaipScheduler, mostViewed } from './_lib/caipScheduler.js';
import { getDb } from './_lib/db/client.js';
import { getCaipAiConfig } from './_lib/openaiBackground.js';

const RECENT_RUNS = 8;

/** The newest month of data on the site, or why it could not be read. */
const latestMonth = (load) => load().then(
  ({ label }) => ({ latestMonth: label }),
  (error) => ({ latestMonth: null, latestMonthProblem: error.message }),
);

async function analysesView({ db, loadLatestMonth }) {
  const [latest, months, analyses] = await Promise.all([latestMonth(loadLatestMonth), analysesByMonth(db), listAnalyses(db)]);
  return { ai: getCaipAiConfig(process.env), ...latest, months, analyses };
}

async function runsView({ db, loadLatestMonth, popular }) {
  const [latest, savedAnalyses, subscriptions, prepared, mostViewedPractices, runs] = await Promise.all([
    latestMonth(loadLatestMonth),
    countAnalyses(db),
    listActiveSubscriptions(db),
    lastPrepared(db),
    mostViewed(db, MAX_POPULAR_PRACTICES, { popular }),
    runsInFull(db, { limit: RECENT_RUNS }),
  ]);
  const practices = [...Map.groupBy(subscriptions, ({ odsCode }) => odsCode)].map(([odsCode, followers]) => ({
    odsCode,
    practiceName: followers[0].practiceName,
    lastMonth: prepared[odsCode]?.month ?? null,
    subscribers: followers.map(({ id, email, confirmedAt }) => ({ id, email, confirmedAt })),
  })).sort((a, b) => a.practiceName.localeCompare(b.practiceName));

  return {
    ai: getCaipAiConfig(process.env),
    ...latest,
    savedAnalyses,
    practices,
    mostViewed: mostViewedPractices,
    runs,
    // Of the newest run, which is the only one that can still be changed.
    jobs: runs.length ? await jobsInFull(db, runs[0].id) : [],
  };
}

const VIEWS = { analyses: analysesView, runs: runsView };

function check(condition, message) {
  if (!condition) throw new SchedulerError(message, 400);
}
const checkMonth = (month) => check(monthDate(month), 'Choose a month.');

async function startRun({ db, admin, body, scheduler }) {
  const { month, popularCount = 0 } = body;
  const force = body.force === true;
  checkMonth(month);
  check(
    Number.isInteger(popularCount) && popularCount >= 0 && popularCount <= MAX_POPULAR_PRACTICES,
    `The number of most-viewed practices must be from 0 to ${MAX_POPULAR_PRACTICES}.`,
  );
  const run = await scheduler.startRun({ month, force, popularCount, by: admin });
  await recordAction(db, admin, force ? 'Ran the monthly analyses again' : 'Started the monthly analyses', month, {
    analyses: run.practiceCount, mostViewed: run.popularCount, archived: run.archivedAnalyses,
  });
  return { run };
}

async function cancelRun({ db, admin, body, scheduler }) {
  const { month, cancelledJobs } = await scheduler.cancelRun(String(body.runId), { by: admin });
  await recordAction(db, admin, 'Cancelled the monthly analyses', month, { stopped: cancelledJobs });
  return { cancelledJobs };
}

async function retryJob({ db, admin, body, scheduler }) {
  await scheduler.retryJob(String(body.runId), String(body.odsCode));
  await recordAction(db, admin, 'Tried a monthly analysis again', body.odsCode);
  return { done: true };
}

async function archiveMonth({ db, admin, body }) {
  checkMonth(body.month);
  await fillInEvidence(db, { month: body.month });
  const { archived } = await archiveAnalyses(db, { month: body.month });
  await refreshAnalysisIndex(db);
  await recordAction(db, admin, 'Archived a month of analyses', body.month, { analyses: archived });
  return { archived };
}

/** `month` is null for the analyses that have none recorded. */
async function removeMonth({ db, admin, body }) {
  if (body.month !== null) checkMonth(body.month);
  const deleted = await deleteMonth(db, body.month);
  await refreshAnalysisIndex(db);
  await recordAction(db, admin, 'Deleted a month of analyses', body.month ?? 'No month recorded', { analyses: deleted });
  return { deleted };
}

async function removeAnalysis({ db, admin, body }) {
  check(ENTITY_CODE_PATTERN.test(body.odsCode), 'Choose a practice.');
  const deleted = await deleteAnalysis(db, body.odsCode);
  await refreshAnalysisIndex(db);
  if (deleted) await recordAction(db, admin, 'Deleted an analysis', body.odsCode);
  return { deleted };
}

async function removeEverything({ db, admin }) {
  const deleted = await deleteEveryAnalysis(db);
  await refreshAnalysisIndex(db);
  await recordAction(db, admin, 'Deleted every analysis', null, { analyses: deleted });
  return { deleted };
}

async function removeSubscriber({ db, admin, body }) {
  check(/^[0-9a-f-]{36}$/.test(body.id), 'Choose a subscriber.');
  const subscription = await cancelSubscription(db, body.id);
  if (!subscription) throw new SchedulerError('That subscriber is no longer on the list.', 404);
  await refreshAnalysisIndex(db);
  await recordAction(db, admin, 'Removed a monthly analysis subscriber', subscription.odsCode);
  return { done: true };
}

const ACTIONS = {
  'start-run': startRun,
  'cancel-run': cancelRun,
  'retry-job': retryJob,
  // What the timer does every 15 minutes, now.
  'check-run': async ({ scheduler }) => ({ progress: await scheduler.advance() }),
  'archive-month': archiveMonth,
  'delete-month': removeMonth,
  'delete-analysis': removeAnalysis,
  'delete-everything': removeEverything,
  'remove-subscriber': removeSubscriber,
};

/** Tests replace the scheduler, the newest month and the most-viewed practices. */
export function createCaipAdminHandler({
  scheduler = createCaipScheduler(),
  loadLatestMonth = loadLatestDataMonth,
  popular = undefined,
} = {}) {
  return async function handler(req, res) {
    const admin = await requireAdmin(req, res);
    if (!admin) return undefined;
    try {
      if (req.method === 'GET') {
        const view = Object.hasOwn(VIEWS, req.query.view) ? VIEWS[req.query.view] : null;
        if (!view) return res.status(400).json({ error: 'Unknown request.' });
        return res.status(200).json(await view({ db: getDb(), loadLatestMonth, popular }));
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.' });
      }
      const body = req.body || {};
      const action = Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : null;
      if (!action) return res.status(400).json({ error: 'Unknown request.' });
      return res.status(200).json(await action({ db: getDb(), admin, body, scheduler }));
    } catch (error) {
      if (error instanceof SchedulerError) return res.status(error.status).json({ error: error.message });
      console.error('A CAIP Analyses request from the admin portal failed:', error);
      return res.status(500).json({ error: 'Something went wrong on our side. Reload the page to see what has changed.' });
    }
  };
}

export default createCaipAdminHandler();

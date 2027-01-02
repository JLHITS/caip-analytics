// Monthly CAIP Analyses.
//
// After a data release an administrator confirms the new month, which starts a
// run: last month's analyses are archived and a job is queued for each practice
// that people follow, and for some of those opened most often. Every 15 minutes a
// check then
//
//   1. sends queued jobs to OpenAI's background queue,
//   2. saves the analyses that have come back, which is when the practice's page
//      starts to show them,
//   3. emails each one to the people who follow the practice,
//   4. closes the run, and emails a summary, once there is nothing left to do.
//
// Anything a check does not get to waits for the next one. Checks may overlap or
// be cut off: see caipRunStore.js for why nothing is written or emailed twice.

import { randomBytes } from 'node:crypto';
import process from 'node:process';
import { PROMPT_VERSION } from '../../src/constants/caipAnalysisVersion.js';
import { analysisMonthId } from '../../src/utils/caipAnalysisHistory.js';
import { fillInEvidence } from './caipAnalysisEvidence.js';
import { refreshAnalysisIndex } from './caipAnalysisIndex.js';
import { archiveAnalyses, savedAnalysis } from './caipAnalyses.js';
import { loadLatestDataMonth } from './caipNationalData.js';
import { createAnalysisMailer } from './caipRunEmails.js';
import { createJobRunner } from './caipRunJobs.js';
import {
  closeCutOffWork,
  completeRun,
  currentRun,
  endRuns,
  findJob,
  insertJobs,
  insertRun,
  joinRun,
  runForMonth,
  runningRuns,
  runsInFull,
  runsToReplace,
  subscribersWaiting,
} from './caipRunStore.js';
import { ODS_CODE_PATTERN, listScheduledPractices } from './caipScheduleStore.js';
import { getDb } from './db/client.js';
import { getCaipAiConfig } from './openaiBackground.js';
import { getAppUrl, sendEmail } from './sendEmail.js';
import { clearCache, readCache, writeCache } from './sharedCache.js';
import * as usageRecords from './usage.js';

const DAY_MS = 24 * 60 * 60_000;

/** The most-viewed practices are those looked up most, of those looked up lately. */
export const MAX_POPULAR_PRACTICES = 500;
const POPULAR_SINCE_MS = 60 * DAY_MS;

// A practice can only join a run while its data is still recent.
const JOINABLE_FOR_MS = 45 * DAY_MS;

// A check stops in good time for the five minutes a function may run.
const CHECK_MS = 240_000;

/** A problem to explain to the administrator. */
export class SchedulerError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'SchedulerError';
    this.status = status;
  }
}

const alreadyStarted = (month, status) => new SchedulerError(
  `A run for ${month} has already been started (${status}). Tick “Run again” to replace it.`, 409,
);

/** The practices and PCNs people open most, for preparing in advance. */
export async function mostViewed(db, limit, usage = usageRecords) {
  if (!limit) return [];
  const practices = await usage.popularPractices(db, { since: new Date(Date.now() - POPULAR_SINCE_MS), limit });
  return practices.filter(({ odsCode }) => ODS_CODE_PATTERN.test(odsCode));
}

// Whether a run is going is kept in the shared cache, so that the timer does not
// wake the database every 15 minutes for the weeks when none is.
const RUNNING_KEY = 'analyses:run-in-progress';

async function noteWhetherRunning(db) {
  const running = (await runningRuns(db)).length > 0;
  await writeCache(RUNNING_KEY, { running }, { ttl: DAY_MS / 1000 });
  return running;
}

/** Whether there is a run to check. Only asks the database if the cache cannot say. */
export async function isRunInProgress() {
  return (await readCache(RUNNING_KEY))?.running ?? noteWhetherRunning(getDb());
}

/** `fetchImpl` is for OpenAI and `send` for email; tests replace these, the national data and the usage records. */
export function createCaipScheduler({
  env = process.env,
  fetchImpl = fetch,
  send = sendEmail,
  appUrl = getAppUrl(),
  loadContext = undefined,
  loadLatestMonth = loadLatestDataMonth,
  usage = usageRecords,
  emailGapMs = undefined,
} = {}) {
  const runner = createJobRunner({ env, fetchImpl, loadContext, usage });
  const mailer = createAnalysisMailer({ env, send, appUrl, gapMs: emailGapMs });

  const somethingChanged = (db) => Promise.all([
    refreshAnalysisIndex(db),
    noteWhetherRunning(db).catch(() => clearCache(RUNNING_KEY)),
  ]);

  /**
   * Confirm a month of data: archive the earlier analyses and queue one for every
   * practice people follow, and for the `popularCount` most-viewed. `force` replaces
   * a run that this month already has.
   */
  async function startRun({ month, by, force = false, popularCount = 0 }) {
    const { apiKeyConfigured, scheduled: settings } = getCaipAiConfig(env);
    if (!apiKeyConfigured) {
      throw new SchedulerError('OPENAI_KEY is not set on the server, so no analyses can be generated.', 503);
    }
    const latest = await loadLatestMonth();
    if (month !== latest.label) {
      throw new SchedulerError(
        `The live site’s newest data is ${latest.label}, not ${month}. Wait for the deployment to finish, then reload this page.`, 409,
      );
    }
    const db = getDb();
    const existing = await runForMonth(db, month);
    if (existing && !force) throw alreadyStarted(month, existing.status);

    const scheduled = await listScheduledPractices(db);
    const followed = new Set(scheduled.map(({ odsCode }) => odsCode));
    const others = (await mostViewed(db, popularCount, usage)).filter(({ odsCode }) => !followed.has(odsCode));
    // Last month's figures are what this month's are compared with.
    await fillInEvidence(db, { except: month }, { loadContext });

    const id = `${latest.id}-${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
    const replaced = await db.transaction(async (tx) => {
      const { jobs } = await endRuns(tx, await runsToReplace(tx, month, force), {
        status: 'superseded', by: by?.id ?? null, reason: 'Replaced by a newer run.',
      });
      const { archived } = await archiveAnalyses(tx, { except: month });
      await insertRun(tx, {
        id, month, forced: force, startedBy: by?.id ?? null, popularRequested: popularCount, archivedAnalyses: archived, settings,
      });
      await insertJobs(tx, id, scheduled, 'scheduled');
      await insertJobs(tx, id, others, 'popular');
      return jobs;
    }).catch((error) => {
      // Two people pressed the button at once: one run per month.
      throw error.code === '23505' ? alreadyStarted(month, 'running') : error;
    });

    if (followed.size + others.length === 0) await completeRun(db, id);
    await somethingChanged(db);
    await runner.stopWriting(replaced.filter((job) => job.status === 'submitted'));
    return (await runsInFull(db, { id }))[0];
  }

  /** Stop a run. Analyses already saved and emails already sent stay as they are. */
  async function cancelRun(id, { by }) {
    const db = getDb();
    const { ended: [run], jobs } = await db.transaction((tx) => endRuns(tx, [id], {
      status: 'cancelled', by: by?.id ?? null, reason: 'Cancelled by an administrator.',
    }));
    if (!run) throw new SchedulerError('That run no longer exists, or has already been stopped.', 404);
    await somethingChanged(db);
    await runner.stopWriting(jobs.filter((job) => job.status === 'submitted'));
    return { month: run.month, cancelledJobs: jobs.length };
  }

  /** Try again with a practice whose analysis failed. */
  async function retryJob(id, odsCode) {
    const db = getDb();
    const job = await findJob(db, id, odsCode);
    if (!job || !(await joinRun(db, id, job))) {
      throw new SchedulerError('That run no longer exists, or has been stopped.', 404);
    }
    await somethingChanged(db);
  }

  /** One check of everything in progress. */
  async function advance() {
    const db = getDb();
    const deadline = Date.now() + CHECK_MS;
    const progress = { submitted: 0, reused: 0, completed: 0, failed: 0, skipped: 0, emailed: 0 };
    const runs = await runningRuns(db);
    if (runs.length) progress.failed += (await closeCutOffWork(db)).jobs;
    for (const run of runs) {
      await runner.submitQueued(db, run, { deadline, progress });
      await runner.collectFinished(db, run, { deadline, progress });
      // The emails link to the page, so it must show the analysis before they go.
      await refreshAnalysisIndex(db);
      await mailer.emailFinished(db, run, { deadline, progress });
      if (await completeRun(db, run.id)) await mailer.emailSummary(db, run.id);
    }
    await somethingChanged(db);
    return { ...progress, idle: runs.length === 0 };
  }

  /** Email one new subscriber the analysis that is already saved, if it is this month's. */
  async function emailSavedAnalysis(db, { odsCode, subscriptionId, month, edition, runId }) {
    await fillInEvidence(db, { odsCode }, { loadContext });
    const analysis = await savedAnalysis(db, odsCode);
    if (analysis?.month !== month) return false;
    // A run has chosen its analysis. Otherwise only one from the current prompt is worth sending.
    if (!runId && analysis.promptVersion !== PROMPT_VERSION) return false;
    const subscriber = (await subscribersWaiting(db, odsCode, edition)).filter(({ id }) => id === subscriptionId);
    const newsItems = await mailer.newsForEmails(db);
    return (await mailer.emailAnalysis(db, analysis, subscriber, { edition, runId, newsItems })) > 0;
  }

  /**
   * Arrange a new subscriber's first analysis, and say when to expect it:
   *
   *   'sent-now'      this month's was ready, so it has been emailed;
   *   'in-progress'   it is being written, or has been added to this month's run;
   *   'next-release'  it comes with the next month of data.
   */
  async function welcomeSubscriber({ odsCode, subscriptionId }) {
    const db = getDb();
    const live = await loadLatestMonth().then((month) => month.label, () => null);
    const run = await currentRun(db);

    // A run for an earlier month than the site now shows is last month's.
    if (['running', 'completed'].includes(run?.status) && run.month === (live ?? run.month)) {
      const job = await findJob(db, run.id, odsCode);
      if (job?.status === 'completed') {
        const sent = await emailSavedAnalysis(db, { odsCode, subscriptionId, month: run.month, edition: run.edition, runId: run.id });
        return sent ? 'sent-now' : 'next-release';
      }
      if (job && !['failed', 'skipped', 'cancelled'].includes(job.status)) return 'in-progress';
      const canJoin = !job && Date.now() - run.startedAt < JOINABLE_FOR_MS && getCaipAiConfig(env).apiKeyConfigured;
      if (canJoin) {
        const practice = (await listScheduledPractices(db)).find((item) => item.odsCode === odsCode);
        if (practice && await joinRun(db, run.id, practice)) {
          await somethingChanged(db);
          return 'in-progress';
        }
      }
    }

    if (!live) return 'next-release';
    const sent = await emailSavedAnalysis(db, { odsCode, subscriptionId, month: live, edition: analysisMonthId(live) });
    return sent ? 'sent-now' : 'next-release';
  }

  return { advance, cancelRun, retryJob, startRun, welcomeSubscriber };
}

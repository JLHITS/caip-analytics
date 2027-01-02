// Monthly scheduled CAIP Analyses.
//
// One run per data refresh. The administrator confirms the refresh, which moves
// the earlier months' cached analyses into history and queues one job per
// scheduled practice (however many people subscribed to it). Each scheduler
// tick then:
//
//   1. submits queued jobs to OpenAI in background mode with a discounted
//      completion window,
//   2. polls submitted jobs and saves finished analyses to `caip-analyses`, the
//      cache the dashboard reads, so the practice's page shows it straight away,
//   3. emails each finished analysis to every active subscriber of that practice,
//   4. closes the run and emails the administrator a summary once nothing is left.
//
// Ticks run from a Vercel cron and from the admin panel. A Firestore lease keeps
// two ticks from working on the same jobs.

import process from 'node:process';
import { randomBytes } from 'node:crypto';
import { getAdminDb } from './firebaseAdmin.js';
import { getAppUrl, sendEmail } from './sendEmail.js';
import { analysisEmail } from './analysisEmail.js';
import { getDb as getDatabase } from './db/client.js';
import { activeNews as listActiveNews } from './news.js';
import { PROMPT_VERSION } from '../../src/constants/caipAnalysisVersion.js';
import { analysisHistoryId, analysisMonthId, previousMonthLabel } from '../../src/utils/caipAnalysisHistory.js';
import { compareAnalysisEvidence } from '../../src/utils/nationalAnalysisPresentation.js';
import {
  buildEntityAnalysisRequest,
  buildEntityEvidence,
  isPcnEntityCode,
  loadCaipNationalContext,
  loadLatestDataMonth,
} from './caipNationalData.js';
import {
  cancelResponse,
  createBackgroundResponse,
  extractResponseText,
  getCaipAiConfig,
  isPendingStatus,
  retrieveResponse,
  summariseUsage,
} from './openaiBackground.js';
import {
  COLLECTIONS,
  ODS_CODE_PATTERN,
  acquireLock,
  getSchedule,
  listActiveSchedules,
  listActiveSubscriptions,
  releaseLock,
  toMillis,
} from './caipScheduleStore.js';
import { runSummaryEmail, scheduleUnsubscribeUrl } from './caipScheduleEmails.js';

export const ANALYSIS_CACHE_KEY = 'entire_timeframe';
// Mirrors getDocumentId in src/utils/caipAnalysisStorage.js.
export const analysisDocumentId = odsCode => `${odsCode}_${ANALYSIS_CACHE_KEY}`;

const DEFAULT_ALERT_RECIPIENT = 'jason.gomez@nhs.net';
const LOCK_NAME = 'scheduler';
export const ACTIVE_JOB_STATUSES = Object.freeze(['queued', 'submitting', 'submitted', 'notifying']);
const RUN_STATUSES_OPEN_TO_JOIN = ['running', 'completed'];

const SUBMIT_LEASE_MS = 5 * 60_000;
const MAX_SUBMIT_ATTEMPTS = 3;
const MAX_GENERATION_ATTEMPTS = 2;
// The 8h window is a target, not a guarantee; allow generous slack before giving up.
const RESPONSE_TIMEOUT_MS = 30 * 60 * 60_000;
const MAX_NOTIFY_ATTEMPTS = 3;
// A new subscriber's practice joins the current run only while its data is recent.
const JOINABLE_RUN_AGE_MS = 45 * 24 * 60 * 60_000;
const SUBMIT_CONCURRENCY = 4;
const POLL_CONCURRENCY = 6;
const BATCH_LIMIT = 400;
// Archived analyses carry their full text, so fewer go in each batch.
const HISTORY_BATCH_LIMIT = 100;
// Figures are worked out afresh for analyses saved without them, for at most
// this many data months (in practice they are all last month's).
const MAX_EVIDENCE_MONTHS = 2;
const EMAIL_GAP_MS = 250;
// "Most viewed" practices are ranked by look-ups, among those opened recently.
export const MAX_POPULAR_PRACTICES = 500;
const POPULAR_LOOKBACK_MS = 60 * 24 * 60 * 60_000;
const NEWS_ITEMS_IN_EMAIL = 3;
const CHANGES_IN_EMAIL = 6;

export class SchedulerError extends Error {
  constructor(message, code = 'scheduler-error', status = 400) {
    super(message);
    this.name = 'SchedulerError';
    this.code = code;
    this.status = status;
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Run `worker` over `items` with a concurrency cap, stopping early when told to. */
async function mapLimit(items, limit, worker, shouldContinue = () => true) {
  let index = 0;
  const lane = async () => {
    while (index < items.length && shouldContinue()) {
      const item = items[index];
      index += 1;
      await worker(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

const omit = (object, keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

const describeError = error => String(error?.message || error || 'Unknown error').slice(0, 500);

/** Plain JSON for the admin panel: timestamps become milliseconds. */
function serialise(data) {
  return Object.fromEntries(Object.entries(data || {}).map(([key, value]) => {
    const millis = value && typeof value === 'object' && !Array.isArray(value) ? toMillis(value) : null;
    return [key, millis ?? value];
  }));
}

// `reason` records why a practice is in the run: 'scheduled' (people subscribe
// to it) or 'popular' (prepared in advance because it is opened often).
function newJob({ odsCode, practiceName }, nowMs, reason = 'scheduled') {
  return {
    odsCode,
    practiceName: practiceName || odsCode,
    entityType: isPcnEntityCode(odsCode) ? 'pcn' : 'practice',
    reason,
    pcnName: '',
    icbName: '',
    status: 'queued',
    attempts: 0,
    generationAttempts: 0,
    responseId: null,
    completionWindow: null,
    windowFallback: false,
    submittedAt: null,
    completedAt: null,
    leaseUntil: null,
    error: null,
    usage: null,
    evidence: [],
    reused: false,
    notifiedSubscriptionIds: [],
    notifyAttempts: 0,
    emailFailures: [],
    createdAt: new Date(nowMs),
    updatedAt: new Date(nowMs),
  };
}

const PUBLIC_JOB_STATUS = {
  queued: 'preparing',
  submitting: 'preparing',
  submitted: 'preparing',
  notifying: 'sending',
  completed: 'ready',
  failed: 'unavailable',
  skipped: 'unavailable',
  cancelled: 'unavailable',
};

export function createCaipScheduler({
  getDb = getAdminDb,
  env = process.env,
  now = () => Date.now(),
  fetchImpl = fetch,
  send = sendEmail,
  loadContext = loadCaipNationalContext,
  loadLatestMonth = loadLatestDataMonth,
  loadNews = () => listActiveNews(getDatabase()),
  appUrl = getAppUrl(),
  logger = console,
  emailGapMs = EMAIL_GAP_MS,
} = {}) {
  const db = () => getDb();
  const runRef = runId => db().collection(COLLECTIONS.runs).doc(runId);
  const jobsCollection = runId => runRef(runId).collection(COLLECTIONS.jobs);
  const stateRef = () => db().collection(COLLECTIONS.state).doc('current');
  const analysisRef = odsCode => db().collection(COLLECTIONS.analyses).doc(analysisDocumentId(odsCode));
  const historyRef = id => db().collection(COLLECTIONS.history).doc(id);
  const stamp = () => new Date(now());
  const alertRecipient = env.CAIP_SCHEDULE_ALERT_EMAIL || DEFAULT_ALERT_RECIPIENT;

  const docsOf = snapshot => snapshot.docs.map(doc => ({ id: doc.id, ref: doc.ref, ...doc.data() }));

  async function sendWithRetry(message, attempts = 3) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await send(message);
      } catch (error) {
        lastError = error;
        if (error?.retryable === false || attempt === attempts) break;
        await sleep(error?.retryAfterMs || 1000 * 2 ** (attempt - 1));
      }
    }
    throw lastError;
  }

  function scheduledEmailMessage(run, job, saved, subscription, { changes = null, newsItems = [] } = {}) {
    const unsubscribeUrl = scheduleUnsubscribeUrl(appUrl, subscription.unsubscribeToken);
    const message = analysisEmail({
      appUrl,
      recipient: subscription.email,
      practiceName: saved.practiceName || job.practiceName,
      odsCode: job.odsCode,
      entityType: job.entityType || (isPcnEntityCode(job.odsCode) ? 'pcn' : 'practice'),
      month: saved.month,
      generatedAt: saved.generatedAt,
      text: saved.analysis,
      evidence: job.evidence || [],
      evidenceMonth: saved.month === run.month ? run.month : null,
      isStale: saved.promptVersion !== PROMPT_VERSION,
      subscription: { unsubscribeUrl },
      changes,
      newsItems,
    });
    return {
      to: subscription.email,
      subject: message.subject,
      html: message.html,
      text: message.text,
      headers: {
        'List-Unsubscribe': `<${unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    };
  }

  // An analysis already written from the run's month of data (a practice that
  // generated its own on the dashboard) is sent as it is, not paid for twice.
  // "Run again" regenerates instead: only analyses saved after it started count.
  function isFreshAnalysis(snapshot, run) {
    if (!snapshot.exists) return false;
    const saved = snapshot.data();
    const since = run.force ? (toMillis(run.createdAt) || 0) : 0;
    return typeof saved.analysis === 'string'
      && saved.analysis.trim().length > 0
      && saved.month === run.month
      && saved.promptVersion === PROMPT_VERSION
      && (toMillis(saved.generatedAt) || 0) >= since;
  }

  /** Cached analyses, all of them or one month's ('' for those saved without a month). */
  async function cachedAnalyses(month = null) {
    const collection = db().collection(COLLECTIONS.analyses);
    if (month) return docsOf(await collection.where('month', '==', month).get());
    const docs = docsOf(await collection.get());
    return month === '' ? docs.filter(doc => !doc.month) : docs;
  }

  /**
   * Move cached analyses out of the cache into `caip-analysis-history`, with the
   * figures each was written from, so practices can read last month's and see
   * what changed. Analyses saved without figures (those generated on the
   * dashboard) have them worked out from their month's published data.
   *
   * A run moves every month but its own (`keepMonth`): analyses already written
   * from the new data stay where the dashboard finds them. An administrator can
   * also move a single month (`month`).
   */
  async function archiveAnalyses({ runId = null, by = null, month = null, keepMonth = null } = {}) {
    const docs = (await cachedAnalyses(month)).filter(doc => !keepMonth || doc.month !== keepMonth);
    const archivable = new Map();
    docs.forEach((doc) => {
      const code = String(doc.odsCode || '').toUpperCase();
      const historyId = analysisHistoryId(code, doc.month);
      if (ODS_CODE_PATTERN.test(code) && historyId && typeof doc.analysis === 'string' && doc.analysis.trim()) {
        archivable.set(doc.id, { code, historyId });
      }
    });

    const missing = new Map();
    docs.forEach((doc) => {
      if (!archivable.has(doc.id) || (Array.isArray(doc.evidence) && doc.evidence.length)) return;
      missing.set(doc.month, [...(missing.get(doc.month) || []), doc]);
    });
    const evidence = new Map();
    const months = [...missing.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, MAX_EVIDENCE_MONTHS);
    for (const [month, group] of months) {
      let context;
      try {
        context = await loadContext({ month, fetchImpl, includeHistory: false });
      } catch (error) {
        logger.error(`Figures for archived ${month} analyses could not be worked out:`, describeError(error));
        continue;
      }
      group.forEach((doc) => {
        try {
          const entries = buildEntityEvidence(context, archivable.get(doc.id).code);
          if (entries?.length) evidence.set(doc.id, entries);
        } catch (error) {
          logger.error(`Figures for the archived analysis ${doc.id} could not be worked out:`, describeError(error));
        }
      });
    }

    const archivedAt = stamp();
    for (let index = 0; index < docs.length; index += HISTORY_BATCH_LIMIT) {
      const batch = db().batch();
      docs.slice(index, index + HISTORY_BATCH_LIMIT).forEach((doc) => {
        const target = archivable.get(doc.id);
        if (target) {
          batch.set(historyRef(target.historyId), {
            odsCode: target.code,
            practiceName: doc.practiceName || target.code,
            month: doc.month,
            analysis: doc.analysis,
            generatedAt: doc.generatedAt || null,
            promptVersion: doc.promptVersion || null,
            source: doc.source || 'dashboard',
            model: doc.model || null,
            evidence: Array.isArray(doc.evidence) && doc.evidence.length ? doc.evidence : (evidence.get(doc.id) || []),
            archivedAt,
            archivedByRun: runId,
            ...(by ? { archivedBy: by } : {}),
          });
        }
        batch.delete(doc.ref);
      });
      await batch.commit();
    }
    return { archived: archivable.size, cleared: docs.length };
  }

  function checkCachedMonth(month) {
    if (month !== '' && !analysisMonthId(month)) {
      throw new SchedulerError('month must look like "September 2026".', 'invalid-month', 400);
    }
  }

  /** Archive one month's cached analyses by hand, leaving every other month in place. */
  async function archiveCachedMonth({ month, by = null } = {}) {
    checkCachedMonth(month);
    if (month === '') throw new SchedulerError('Analyses saved without a month can be deleted but not archived.', 'invalid-month', 400);
    const result = await archiveAnalyses({ month, by });
    logger.info?.('CAIP analyses archived by an administrator.', { month, ...result, by });
    return { month, ...result };
  }

  /** Delete one month's cached analyses outright, without keeping them in history. */
  async function deleteCachedMonth({ month, by = null } = {}) {
    checkCachedMonth(month);
    const docs = await cachedAnalyses(month);
    for (let index = 0; index < docs.length; index += BATCH_LIMIT) {
      const batch = db().batch();
      docs.slice(index, index + BATCH_LIMIT).forEach(doc => batch.delete(doc.ref));
      await batch.commit();
    }
    logger.info?.('CAIP analyses deleted by an administrator.', { month, deleted: docs.length, by });
    return { month, deleted: docs.length };
  }

  async function countHistory(month) {
    const query = db().collection(COLLECTIONS.history).where('month', '==', month);
    if (typeof query.count === 'function') return (await query.count().get()).data().count;
    return (await query.get()).size;
  }

  /**
   * The cached analyses month by month, newest first, with how many of each
   * month are already archived, and the newest data month on the live site.
   */
  async function summariseCachedMonths() {
    const [latest, docs] = await Promise.all([
      loadLatestMonth({ fetchImpl }).catch(() => null),
      cachedAnalyses(),
    ]);
    const groups = new Map();
    docs.forEach((doc) => {
      const month = typeof doc.month === 'string' ? doc.month : '';
      const group = groups.get(month) || { month, count: 0, scheduled: 0, firstGeneratedAt: null, lastGeneratedAt: null };
      const generatedAt = toMillis(doc.generatedAt);
      group.count += 1;
      if (doc.source === 'scheduled') group.scheduled += 1;
      if (generatedAt) {
        group.firstGeneratedAt = Math.min(group.firstGeneratedAt ?? generatedAt, generatedAt);
        group.lastGeneratedAt = Math.max(group.lastGeneratedAt ?? generatedAt, generatedAt);
      }
      groups.set(month, group);
    });

    const latestMonth = latest?.label || null;
    const comparisonMonth = latestMonth ? previousMonthLabel(latestMonth) : null;
    const months = [...groups.values()].sort((a, b) => String(analysisMonthId(b.month) || '').localeCompare(String(analysisMonthId(a.month) || '')));
    await Promise.all(months.map(async (group) => {
      group.archived = analysisMonthId(group.month) ? await countHistory(group.month).catch(() => null) : null;
    }));
    const comparison = comparisonMonth
      ? { month: comparisonMonth, archived: months.find(group => group.month === comparisonMonth)?.archived ?? await countHistory(comparisonMonth).catch(() => null) }
      : null;
    return { latestDataMonth: latestMonth, total: docs.length, months, comparison };
  }

  /**
   * The practices people open most, among those opened in the last 60 days:
   * worth preparing in advance so most visitors find an analysis waiting.
   */
  async function listPopularPractices(limit) {
    const wanted = Math.max(0, Math.min(MAX_POPULAR_PRACTICES, Math.floor(Number(limit) || 0)));
    if (!wanted) return [];
    const since = now() - POPULAR_LOOKBACK_MS;
    const snapshot = await db().collection(COLLECTIONS.practiceUsage)
      .orderBy('count', 'desc')
      .limit(Math.min(1500, wanted * 3 + 50))
      .get();
    return docsOf(snapshot)
      .map(doc => ({
        odsCode: String(doc.odsCode || doc.id).toUpperCase(),
        practiceName: doc.gpName || doc.odsCode || doc.id,
        views: Number(doc.count || 0),
        lastUsed: toMillis(doc.lastUsed),
      }))
      .filter(item => ODS_CODE_PATTERN.test(item.odsCode) && (item.lastUsed || 0) >= since)
      .slice(0, wanted);
  }

  /** The analysis archived for this practice last month, if it carries figures. */
  async function previousFigures(run, odsCode) {
    const month = previousMonthLabel(run.month);
    const id = analysisHistoryId(odsCode, month);
    if (!id) return null;
    const snapshot = await historyRef(id).get();
    const evidence = snapshot.exists ? snapshot.data().evidence : null;
    return Array.isArray(evidence) && evidence.length ? { month, evidence } : null;
  }

  /** What the monthly email adds around the analysis: last month's comparison and site news. */
  async function emailExtras(run, job, newsItems) {
    let changes = null;
    try {
      const previous = await previousFigures(run, job.odsCode);
      const rows = previous ? compareAnalysisEvidence(previous.evidence, job.evidence || []) : [];
      if (rows.length) changes = { month: previous.month, rows: rows.slice(0, CHANGES_IN_EMAIL) };
    } catch (error) {
      logger.error(`Last month's figures for ${job.odsCode} could not be read:`, describeError(error));
    }
    return { changes, newsItems };
  }

  async function activeNews() {
    try {
      return (await loadNews()).slice(0, NEWS_ITEMS_IN_EMAIL);
    } catch (error) {
      logger.error('News for the monthly emails could not be read:', describeError(error));
      return [];
    }
  }

  async function countAnalyses() {
    const collection = db().collection(COLLECTIONS.analyses);
    if (typeof collection.count === 'function') {
      const aggregate = await collection.count().get();
      return aggregate.data().count;
    }
    return (await collection.get()).size;
  }

  // The lifetime counter the dashboard shows. Left alone if it has never been
  // seeded, so the browser's one-time seed from the cache still runs.
  async function incrementTotalAnalyses() {
    const ref = db().collection(COLLECTIONS.stats).doc('global');
    await db().runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const total = snapshot.exists ? snapshot.data().totalAnalyses : undefined;
      if (typeof total === 'number') transaction.set(ref, { totalAnalyses: total + 1 }, { merge: true });
    });
  }

  /* ------------------------------ Starting a run ----------------------------- */

  async function cancelRun(runId, { reason = 'cancelled', by = null } = {}) {
    const runSnap = await runRef(runId).get();
    if (!runSnap.exists) throw new SchedulerError('That run no longer exists.', 'not-found', 404);
    const jobs = docsOf(await jobsCollection(runId).where('status', 'in', ACTIVE_JOB_STATUSES).get());
    const apiKey = env.OPENAI_KEY;
    await mapLimit(jobs.filter(job => job.status === 'submitted' && job.responseId), POLL_CONCURRENCY, async (job) => {
      try {
        await cancelResponse({ apiKey, id: job.responseId, fetchImpl });
      } catch (error) {
        logger.error(`Could not cancel OpenAI response ${job.responseId}:`, describeError(error));
      }
    });
    const message = reason === 'superseded' ? 'Replaced by a newer run for the same month.' : 'Cancelled by an administrator.';
    for (let index = 0; index < jobs.length; index += BATCH_LIMIT) {
      const batch = db().batch();
      jobs.slice(index, index + BATCH_LIMIT).forEach(job => batch.update(job.ref, {
        status: 'cancelled', error: message, completedAt: stamp(), leaseUntil: null, updatedAt: stamp(),
      }));
      await batch.commit();
    }
    await runRef(runId).update({
      status: reason === 'superseded' ? 'superseded' : 'cancelled',
      cancelledAt: stamp(),
      cancelledBy: by,
      updatedAt: stamp(),
    });
    return { runId, cancelledJobs: jobs.length };
  }

  /**
   * Confirm a data refresh: check the deployed data really is `month`, move the
   * cached analyses into history, and queue one job per scheduled practice or
   * PCN, plus (optionally) the `popularCount` most-viewed practices.
   */
  async function startRun({ month, triggeredBy = null, force = false, popularCount = 0 } = {}) {
    const config = getCaipAiConfig(env);
    if (!config.apiKeyConfigured) {
      throw new SchedulerError('OPENAI_KEY is not set on the server, so no analyses can be generated.', 'not-configured', 503);
    }

    const latest = await loadLatestMonth({ fetchImpl });
    if (month && month !== latest.label) {
      throw new SchedulerError(
        `The live site’s newest data is ${latest.label}, not ${month}. Wait for the deployment to finish, then reload this page.`,
        'month-mismatch',
        409,
      );
    }

    const existing = docsOf(await db().collection(COLLECTIONS.runs).where('monthId', '==', latest.id).get())
      .filter(run => !['cancelled', 'superseded'].includes(run.status));
    if (existing.length && !force) {
      throw new SchedulerError(
        `A run for ${latest.label} has already been started (${existing[0].status}). Tick “Run again” to replace it.`,
        'run-exists',
        409,
      );
    }
    for (const run of existing) await cancelRun(run.id, { reason: 'superseded', by: triggeredBy });

    const startedAt = now();
    const runId = `${latest.id}-${startedAt.toString(36)}${randomBytes(2).toString('hex')}`;
    const schedules = await listActiveSchedules(db());
    const scheduledCodes = new Set(schedules.map(schedule => schedule.odsCode));
    const popularRequested = Math.max(0, Math.min(MAX_POPULAR_PRACTICES, Math.floor(Number(popularCount) || 0)));
    const popular = (await listPopularPractices(popularRequested)).filter(item => !scheduledCodes.has(item.odsCode));
    const { archived, cleared } = await archiveAnalyses({ runId, keepMonth: latest.label });
    const jobCount = schedules.length + popular.length;
    const run = {
      runId,
      month: latest.label,
      monthId: latest.id,
      status: jobCount ? 'running' : 'completed',
      force: Boolean(force),
      triggeredBy,
      createdAt: new Date(startedAt),
      updatedAt: new Date(startedAt),
      completedAt: jobCount ? null : new Date(startedAt),
      deletedAnalyses: cleared,
      archivedAnalyses: archived,
      practiceCount: jobCount,
      scheduledPracticeCount: schedules.length,
      popularPracticeCount: popular.length,
      popularRequested,
      subscriberCount: schedules.reduce((sum, schedule) => sum + Number(schedule.activeSubscribers || 0), 0),
      model: config.scheduled.model,
      reasoningEffort: config.scheduled.reasoningEffort,
      maxOutputTokens: config.scheduled.maxOutputTokens,
      completionWindow: config.scheduled.completionWindow,
      counts: { queued: jobCount },
      emailsSent: 0,
      emailsFailed: 0,
      usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0 },
      summaryEmailedAt: null,
      lastError: null,
    };

    await runRef(runId).set(run);
    const jobs = [
      ...schedules.map(schedule => newJob(schedule, startedAt, 'scheduled')),
      ...popular.map(item => newJob(item, startedAt, 'popular')),
    ];
    for (let index = 0; index < jobs.length; index += BATCH_LIMIT) {
      const batch = db().batch();
      jobs.slice(index, index + BATCH_LIMIT).forEach(job => batch.set(jobsCollection(runId).doc(job.odsCode), job));
      await batch.commit();
    }
    await stateRef().set({ runId, month: latest.label, monthId: latest.id, updatedAt: new Date(startedAt) });
    logger.info?.('CAIP scheduled run started.', { runId, scheduled: schedules.length, popular: popular.length, archived });
    return serialise(run);
  }

  /* ------------------------------- Submitting ------------------------------- */

  async function submitJob(run, job, context, config, summary, state) {
    const request = buildEntityAnalysisRequest(context, job.odsCode);
    if (!request) {
      await job.ref.update({
        status: 'skipped',
        error: isPcnEntityCode(job.odsCode)
          ? `${job.odsCode} has no member practices in the ${run.month} appointment data.`
          : `${job.odsCode} is not in the ${run.month} appointment data (it may have closed or merged).`,
        completedAt: stamp(),
        updatedAt: stamp(),
      });
      summary.skipped += 1;
      return;
    }
    const identity = {
      practiceName: request.practiceName,
      pcnName: request.pcnName,
      icbName: request.icbName,
      evidence: request.evidence,
    };

    // Someone generated this month's analysis on the dashboard after the refresh:
    // send that one rather than paying for a second.
    if (isFreshAnalysis(await analysisRef(job.odsCode).get(), run)) {
      await job.ref.update({ ...identity, status: 'notifying', reused: true, completedAt: stamp(), error: null, updatedAt: stamp() });
      summary.reused += 1;
      return;
    }

    const attempts = Number(job.attempts || 0) + 1;
    await job.ref.update({
      ...identity,
      status: 'submitting',
      attempts,
      leaseUntil: new Date(now() + SUBMIT_LEASE_MS),
      updatedAt: stamp(),
    });

    try {
      const result = await createBackgroundResponse({
        apiKey: env.OPENAI_KEY,
        model: run.model || config.scheduled.model,
        instructions: request.systemPrompt,
        input: request.userPrompt,
        reasoningEffort: run.reasoningEffort || config.scheduled.reasoningEffort,
        maxOutputTokens: run.maxOutputTokens || config.scheduled.maxOutputTokens,
        completionWindow: run.completionWindow || config.scheduled.completionWindow,
        metadata: { caip_run: run.id, ods_code: job.odsCode },
        fetchImpl,
      });
      await job.ref.update({
        status: 'submitted',
        responseId: result.id,
        completionWindow: result.completionWindow,
        windowFallback: result.windowFallback,
        windowError: result.windowError || null,
        submittedAt: stamp(),
        leaseUntil: null,
        error: null,
        updatedAt: stamp(),
      });
      summary.submitted += 1;
    } catch (error) {
      const rateLimited = error?.status === 429;
      if (rateLimited) state.rateLimited = true;
      // A 429 is OpenAI's queue being full, not a fault with this practice.
      const attemptsUsed = rateLimited ? attempts - 1 : attempts;
      const retry = rateLimited || (error?.retryable !== false && attemptsUsed < MAX_SUBMIT_ATTEMPTS);
      await job.ref.update({
        status: retry ? 'queued' : 'failed',
        attempts: attemptsUsed,
        leaseUntil: null,
        error: describeError(error),
        completedAt: retry ? null : stamp(),
        updatedAt: stamp(),
      });
      if (!retry) summary.failed += 1;
      logger.error(`CAIP scheduled submission failed for ${job.odsCode}:`, describeError(error));
    }
  }

  async function submitQueued(run, deadline, summary, contexts) {
    const nowMs = now();
    const jobs = docsOf(await jobsCollection(run.id).where('status', 'in', ['queued', 'submitting']).get())
      .filter(job => job.status === 'queued' || (toMillis(job.leaseUntil) || 0) < nowMs);
    if (!jobs.length) return;

    const config = getCaipAiConfig(env);
    if (!config.apiKeyConfigured) {
      await runRef(run.id).update({ lastError: 'OPENAI_KEY is not set on the server.', updatedAt: stamp() });
      return;
    }

    let context = contexts.get(run.month);
    if (!context) {
      try {
        context = await loadContext({ month: run.month, fetchImpl });
        contexts.set(run.month, context);
      } catch (error) {
        logger.error(`CAIP scheduler could not load ${run.month} data:`, describeError(error));
        await runRef(run.id).update({ lastError: `Could not load ${run.month} data: ${describeError(error)}`, updatedAt: stamp() });
        return;
      }
    }

    const state = { rateLimited: false };
    await mapLimit(jobs, SUBMIT_CONCURRENCY, async (job) => {
      try {
        await submitJob(run, job, context, config, summary, state);
      } catch (error) {
        logger.error(`CAIP scheduled job ${job.odsCode} could not be submitted:`, describeError(error));
      }
    }, () => !state.rateLimited && deadline - now() > 30_000);
  }

  /* -------------------------------- Polling --------------------------------- */

  async function requeueOrFail(job, message, summary, { allowRetry = true, usage = null } = {}) {
    const generationAttempts = Number(job.generationAttempts || 0) + 1;
    const retry = allowRetry && generationAttempts < MAX_GENERATION_ATTEMPTS;
    await job.ref.update({
      status: retry ? 'queued' : 'failed',
      generationAttempts,
      attempts: 0,
      responseId: retry ? null : job.responseId,
      error: message.slice(0, 500),
      completedAt: retry ? null : stamp(),
      ...(usage ? { usage } : {}),
      updatedAt: stamp(),
    });
    if (!retry) summary.failed += 1;
  }

  async function saveAnalysis(run, job, text, response) {
    const generatedAt = stamp();
    await analysisRef(job.odsCode).set({
      odsCode: job.odsCode,
      practiceName: job.practiceName || job.odsCode,
      month: run.month,
      cacheKey: ANALYSIS_CACHE_KEY,
      scope: ANALYSIS_CACHE_KEY,
      analysis: text,
      generatedAt,
      promptVersion: PROMPT_VERSION,
      source: 'scheduled',
      model: response.model || run.model,
      runId: run.id,
      // Kept with the analysis so next month's can show what changed.
      evidence: job.evidence || [],
    });
    // Best effort, as on the dashboard: the analysis is saved either way.
    try {
      await db().collection(COLLECTIONS.analysisEvents).add({
        odsCode: job.odsCode,
        practiceName: job.practiceName || job.odsCode,
        pcnName: job.pcnName || '',
        icbName: job.icbName || '',
        month: run.month,
        scope: ANALYSIS_CACHE_KEY,
        promptVersion: PROMPT_VERSION,
        source: 'scheduled',
        createdAt: generatedAt,
      });
      await incrementTotalAnalyses();
      await db().collection(COLLECTIONS.schedules).doc(job.odsCode).set(
        { lastRunMonth: run.month, lastAnalysisAt: generatedAt, updatedAt: generatedAt },
        { merge: true },
      );
    } catch (error) {
      logger.error(`CAIP analytics for ${job.odsCode} not recorded:`, describeError(error));
    }
  }

  async function pollJob(run, job, summary) {
    let response;
    try {
      response = await retrieveResponse({ apiKey: env.OPENAI_KEY, id: job.responseId, fetchImpl });
    } catch (error) {
      if (error?.status === 404) {
        await requeueOrFail(job, 'OpenAI no longer has this response.', summary);
      } else {
        logger.error(`CAIP poll for ${job.odsCode} failed; will retry:`, describeError(error));
      }
      return;
    }

    if (isPendingStatus(response.status)) {
      if (now() - (toMillis(job.submittedAt) || now()) > RESPONSE_TIMEOUT_MS) {
        try {
          await cancelResponse({ apiKey: env.OPENAI_KEY, id: job.responseId, fetchImpl });
        } catch { /* it may have just finished; the job is retried either way */ }
        await requeueOrFail(job, 'OpenAI did not finish within 30 hours.', summary);
      }
      return;
    }

    const usage = summariseUsage(response);
    if (response.status === 'completed') {
      const text = extractResponseText(response);
      if (!text) {
        await requeueOrFail(job, 'OpenAI returned a completed response with no text.', summary, { usage });
        return;
      }
      await saveAnalysis(run, job, text, response);
      await job.ref.update({
        status: 'notifying',
        completedAt: stamp(),
        usage,
        model: response.model || run.model,
        error: null,
        updatedAt: stamp(),
      });
      summary.completed += 1;
      return;
    }

    const reason = response.status === 'incomplete'
      ? `incomplete (${response.incomplete_details?.reason || 'unknown reason'})`
      : (response.error?.message || response.status);
    await requeueOrFail(job, `OpenAI response ${response.status}: ${reason}`, summary, {
      // Retrying cannot help a cancelled response or one that ran out of tokens.
      allowRetry: response.status !== 'cancelled' && response.incomplete_details?.reason !== 'max_output_tokens',
      usage,
    });
  }

  async function pollSubmitted(run, deadline, summary) {
    const jobs = docsOf(await jobsCollection(run.id).where('status', '==', 'submitted').get());
    await mapLimit(jobs, POLL_CONCURRENCY, async (job) => {
      try {
        await pollJob(run, job, summary);
      } catch (error) {
        logger.error(`CAIP scheduled job ${job.odsCode} could not be checked:`, describeError(error));
      }
    }, () => deadline - now() > 15_000);
  }

  /* ------------------------------- Notifying -------------------------------- */

  async function notifyJob(run, job, summary, newsItems) {
    const savedSnap = await analysisRef(job.odsCode).get();
    const saved = savedSnap.exists ? savedSnap.data() : null;
    if (!saved?.analysis || saved.month !== run.month) {
      await job.ref.update({
        status: 'failed',
        error: 'The saved analysis was removed before it could be emailed.',
        updatedAt: stamp(),
      });
      summary.failed += 1;
      return;
    }

    const already = new Set(job.notifiedSubscriptionIds || []);
    const seenEmails = new Set();
    const pending = (await listActiveSubscriptions(db(), job.odsCode)).filter((subscription) => {
      if (already.has(subscription.id) || seenEmails.has(subscription.email)) return false;
      // Emailed this month's analysis when they signed up, before the run began.
      if (!run.force && subscription.lastEmailedMonth === run.month) return false;
      seenEmails.add(subscription.email);
      return true;
    });

    const sent = [];
    const failures = [];
    const extras = pending.length ? await emailExtras(run, job, newsItems) : null;
    for (const subscription of pending) {
      try {
        await sendWithRetry(scheduledEmailMessage(run, job, saved, subscription, extras));
        sent.push(subscription.id);
      } catch (error) {
        failures.push({ subscriptionId: subscription.id, error: describeError(error).slice(0, 300) });
        logger.error(`CAIP scheduled email for ${job.odsCode} failed:`, describeError(error));
      }
      if (emailGapMs) await sleep(emailGapMs);
    }

    const notifyAttempts = Number(job.notifyAttempts || 0) + 1;
    const done = failures.length === 0 || notifyAttempts >= MAX_NOTIFY_ATTEMPTS;
    await job.ref.update({
      notifiedSubscriptionIds: [...already, ...sent],
      notifyAttempts,
      emailFailures: failures,
      status: done ? 'completed' : 'notifying',
      notifiedAt: done ? stamp() : null,
      updatedAt: stamp(),
    });
    summary.notified += sent.length;
  }

  async function notifyReady(run, deadline, summary) {
    const jobs = docsOf(await jobsCollection(run.id).where('status', '==', 'notifying').get());
    if (!jobs.length) return;
    const newsItems = await activeNews();
    for (const job of jobs) {
      if (deadline - now() < 15_000) break;
      try {
        await notifyJob(run, job, summary, newsItems);
      } catch (error) {
        logger.error(`CAIP scheduled job ${job.odsCode} could not be emailed:`, describeError(error));
      }
    }
  }

  /* ------------------------------ Finishing a run ---------------------------- */

  async function refreshRun(run) {
    const jobs = docsOf(await jobsCollection(run.id).get());
    const counts = { queued: 0, submitting: 0, submitted: 0, notifying: 0, completed: 0, failed: 0, skipped: 0, cancelled: 0 };
    const usage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0 };
    let emailsSent = 0;
    let emailsFailed = 0;
    jobs.forEach((job) => {
      counts[job.status] = (counts[job.status] || 0) + 1;
      Object.keys(usage).forEach((key) => { usage[key] += Number(job.usage?.[key] || 0); });
      emailsSent += (job.notifiedSubscriptionIds || []).length;
      if (job.status === 'completed') emailsFailed += (job.emailFailures || []).length;
    });
    const open = ACTIVE_JOB_STATUSES.reduce((sum, status) => sum + counts[status], 0);

    const current = (await runRef(run.id).get()).data();
    if (current?.status !== 'running') return { id: run.id, status: current?.status, counts };

    const update = { counts, usage, emailsSent, emailsFailed, practiceCount: jobs.length, updatedAt: stamp() };
    if (open === 0) {
      update.status = 'completed';
      update.completedAt = stamp();
    }
    await runRef(run.id).update(update);

    if (open === 0 && !current.summaryEmailedAt && jobs.length > 0) {
      try {
        const message = runSummaryEmail({ appUrl, run: { ...current, ...update }, jobs });
        await sendWithRetry({ to: alertRecipient, subject: message.subject, html: message.html, text: message.text });
        await runRef(run.id).update({ summaryEmailedAt: stamp() });
      } catch (error) {
        logger.error('CAIP run summary email failed:', describeError(error));
      }
    }
    return { id: run.id, status: update.status || 'running', counts };
  }

  /**
   * One scheduler tick, bounded by `budgetMs` so it ends well inside the
   * function's time limit. Anything unfinished waits for the next tick.
   */
  async function advance({ budgetMs = 240_000 } = {}) {
    const startedAt = now();
    const deadline = startedAt + budgetMs;
    const running = docsOf(await db().collection(COLLECTIONS.runs).where('status', '==', 'running').get());
    if (!running.length) return { idle: true };

    const holder = randomBytes(8).toString('hex');
    const locked = await acquireLock(db(), LOCK_NAME, { holder, leaseMs: budgetMs + 60_000, now: startedAt });
    if (!locked) return { locked: true };

    const summary = { submitted: 0, reused: 0, completed: 0, failed: 0, skipped: 0, notified: 0, runs: [] };
    const contexts = new Map();
    try {
      for (const run of running) {
        await submitQueued(run, deadline, summary, contexts);
        await pollSubmitted(run, deadline, summary);
        await notifyReady(run, deadline, summary);
        summary.runs.push(await refreshRun(run));
      }
    } finally {
      await releaseLock(db(), LOCK_NAME, holder).catch(error => logger.error('CAIP scheduler lock release failed:', describeError(error)));
    }
    return summary;
  }

  /* ------------------------------ Subscribers ------------------------------- */

  /**
   * A subscription was just confirmed. Decide how this person gets their first
   * analysis: straight away if this month's is already done, with the rest of
   * the practice's subscribers if it is in progress, or by adding the practice
   * to the current run if it is new to it. Returns 'sent-now', 'in-progress'
   * or 'next-release'.
   */
  /**
   * A new subscriber's first analysis. If this month's run covers their practice
   * they get it from the run (now, if it's finished). Otherwise, if the practice
   * already has an analysis written from the live month's data (generated on the
   * dashboard), it's emailed straight away. Failing both, it arrives with the
   * next data release.
   */
  async function onSubscriptionConfirmed({ odsCode, subscriptionId }) {
    const latest = await loadLatestMonth({ fetchImpl }).catch(() => null);
    const outcome = await joinCurrentRun({ odsCode, subscriptionId, liveMonth: latest?.label || null });
    if (outcome === 'send-failed') return 'next-release';
    if (outcome !== 'next-release' || !latest) return outcome;
    return (await sendSavedAnalysis({ odsCode, subscriptionId, month: latest.label })) ? 'sent-now' : 'next-release';
  }

  /** Email the analysis already saved for the live month, with its figures. */
  async function sendSavedAnalysis({ odsCode, subscriptionId, month }) {
    const savedSnap = await analysisRef(odsCode).get();
    const saved = savedSnap.exists ? savedSnap.data() : null;
    if (typeof saved?.analysis !== 'string' || !saved.analysis.trim()) return false;
    if (saved.month !== month || saved.promptVersion !== PROMPT_VERSION) return false;
    const subscription = (await listActiveSubscriptions(db(), odsCode)).find(item => item.id === subscriptionId);
    if (!subscription) return false;

    let evidence = Array.isArray(saved.evidence) ? saved.evidence : [];
    if (!evidence.length) {
      try {
        evidence = buildEntityEvidence(await loadContext({ month, fetchImpl, includeHistory: false }), odsCode) || [];
      } catch (error) {
        logger.error(`Figures for ${odsCode}'s ${month} analysis could not be worked out:`, describeError(error));
      }
    }
    const run = { month };
    const job = {
      odsCode,
      practiceName: saved.practiceName || odsCode,
      entityType: isPcnEntityCode(odsCode) ? 'pcn' : 'practice',
      evidence,
    };
    try {
      const extras = await emailExtras(run, job, await activeNews());
      await sendWithRetry(scheduledEmailMessage(run, job, saved, subscription, extras));
    } catch (error) {
      logger.error(`First CAIP analysis email for ${odsCode} failed:`, describeError(error));
      return false;
    }
    // So this month's run, if one starts later, doesn't send it to them again.
    await db().collection(COLLECTIONS.subscriptions).doc(subscriptionId).update({ lastEmailedMonth: month, updatedAt: stamp() });
    return true;
  }

  async function joinCurrentRun({ odsCode, subscriptionId, liveMonth }) {
    const stateSnap = await stateRef().get();
    if (!stateSnap.exists) return 'next-release';
    const { runId } = stateSnap.data();
    const runSnap = await runRef(runId).get();
    if (!runSnap.exists) return 'next-release';
    const run = { id: runId, ...runSnap.data() };
    if (!RUN_STATUSES_OPEN_TO_JOIN.includes(run.status)) return 'next-release';
    // Newer data is live than the last run used: that run is last month's.
    if (liveMonth && run.month !== liveMonth) return 'next-release';

    const jobRef = jobsCollection(runId).doc(odsCode);
    const jobSnap = await jobRef.get();
    if (jobSnap.exists) {
      const job = { id: odsCode, ref: jobRef, ...jobSnap.data() };
      if (ACTIVE_JOB_STATUSES.includes(job.status)) return 'in-progress';
      if (job.status !== 'completed') return 'next-release';

      const savedSnap = await analysisRef(odsCode).get();
      const saved = savedSnap.exists ? savedSnap.data() : null;
      if (!saved?.analysis || saved.month !== run.month) return 'next-release';
      const subscription = (await listActiveSubscriptions(db(), odsCode)).find(item => item.id === subscriptionId);
      if (!subscription) return 'next-release';
      try {
        const extras = await emailExtras(run, job, await activeNews());
        await sendWithRetry(scheduledEmailMessage(run, job, saved, subscription, extras));
      } catch (error) {
        logger.error(`First CAIP analysis email for ${odsCode} failed:`, describeError(error));
        return 'send-failed';
      }
      await db().runTransaction(async (transaction) => {
        const fresh = await transaction.get(jobRef);
        const ids = new Set(fresh.data()?.notifiedSubscriptionIds || []);
        ids.add(subscriptionId);
        transaction.update(jobRef, { notifiedSubscriptionIds: [...ids], updatedAt: stamp() });
      });
      return 'sent-now';
    }

    if (now() - (toMillis(run.createdAt) || 0) > JOINABLE_RUN_AGE_MS) return 'next-release';
    if (!getCaipAiConfig(env).apiKeyConfigured) return 'next-release';
    const schedule = await getSchedule(db(), odsCode);
    await jobRef.set(newJob({ odsCode, practiceName: schedule?.practiceName }, now(), 'scheduled'));
    await runRef(runId).update({
      status: 'running',
      completedAt: null,
      practiceCount: Number(run.practiceCount || 0) + 1,
      updatedAt: stamp(),
    });
    return 'in-progress';
  }

  /** What the dashboard may show about a practice: no personal details. */
  async function getPracticeStatus(odsCode) {
    const [schedule, stateSnap] = await Promise.all([getSchedule(db(), odsCode), stateRef().get()]);
    let currentRun = null;
    if (stateSnap.exists) {
      const { runId } = stateSnap.data();
      const runSnap = await runRef(runId).get();
      const run = runSnap.exists ? runSnap.data() : null;
      if (run && RUN_STATUSES_OPEN_TO_JOIN.includes(run.status)) {
        const jobSnap = await jobsCollection(runId).doc(odsCode).get();
        currentRun = {
          month: run.month,
          status: jobSnap.exists ? (PUBLIC_JOB_STATUS[jobSnap.data().status] || 'unavailable') : 'not-included',
        };
      }
    }
    return {
      odsCode,
      scheduled: Boolean(schedule?.active && Number(schedule.activeSubscribers || 0) > 0),
      lastAnalysisMonth: schedule?.lastRunMonth || null,
      currentRun,
    };
  }

  /** Everything the admin panel shows. Subscriber addresses are admin-only. */
  async function getOverview() {
    const config = getCaipAiConfig(env);
    const [latest, schedules, subscriptions, runsSnap, stateSnap, analysesCount, popularPractices] = await Promise.all([
      loadLatestMonth({ fetchImpl }).catch(error => ({ error: describeError(error) })),
      listActiveSchedules(db()),
      listActiveSubscriptions(db()),
      db().collection(COLLECTIONS.runs).orderBy('createdAt', 'desc').limit(8).get(),
      stateRef().get(),
      countAnalyses().catch(() => null),
      listPopularPractices(200).catch((error) => {
        logger.error('Most-viewed practices could not be read:', describeError(error));
        return [];
      }),
    ]);

    const byPractice = new Map();
    subscriptions.forEach((subscription) => {
      const list = byPractice.get(subscription.odsCode) || [];
      list.push({ id: subscription.id, email: subscription.email, confirmedAt: toMillis(subscription.confirmedAt) });
      byPractice.set(subscription.odsCode, list);
    });

    const runs = docsOf(runsSnap).map(run => serialise(omit(run, ['ref'])));
    const currentRunId = stateSnap.exists ? stateSnap.data().runId : null;
    let currentRun = runs.find(run => run.id === currentRunId) || null;
    if (currentRunId && !currentRun) {
      const snapshot = await runRef(currentRunId).get();
      currentRun = snapshot.exists ? serialise({ id: currentRunId, ...snapshot.data() }) : null;
    }
    if (currentRun) {
      const jobs = docsOf(await jobsCollection(currentRun.id).get());
      currentRun.jobs = jobs
        .map(job => serialise({
          ...omit(job, ['ref', 'evidence', 'notifiedSubscriptionIds', 'emailFailures']),
          emailsSent: (job.notifiedSubscriptionIds || []).length,
          emailsFailed: (job.emailFailures || []).length,
        }))
        .sort((a, b) => String(a.practiceName).localeCompare(String(b.practiceName)));
    }

    const latestRunForMonth = latest?.id
      ? runs.find(run => run.monthId === latest.id && !['cancelled', 'superseded'].includes(run.status)) || null
      : null;

    return {
      config,
      latestDataMonth: latest,
      analysesCount,
      totals: {
        practices: schedules.length,
        subscribers: subscriptions.length,
      },
      schedules: schedules
        .map(schedule => ({
          odsCode: schedule.odsCode,
          practiceName: schedule.practiceName,
          activeSubscribers: Number(schedule.activeSubscribers || 0),
          lastRunMonth: schedule.lastRunMonth || null,
          lastAnalysisAt: toMillis(schedule.lastAnalysisAt),
          createdAt: toMillis(schedule.createdAt),
          subscribers: byPractice.get(schedule.odsCode) || [],
        }))
        .sort((a, b) => String(a.practiceName).localeCompare(String(b.practiceName))),
      // Ranked by look-ups; the admin panel previews which would be prepared.
      popularPractices,
      runs,
      currentRun,
      latestRunForMonth: latestRunForMonth ? { id: latestRunForMonth.id, status: latestRunForMonth.status } : null,
    };
  }

  return {
    advance,
    archiveCachedMonth,
    cancelRun,
    deleteCachedMonth,
    getOverview,
    getPracticeStatus,
    onSubscriptionConfirmed,
    startRun,
    summariseCachedMonths,
  };
}

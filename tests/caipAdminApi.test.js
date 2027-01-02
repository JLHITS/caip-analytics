import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { createCaipAdminHandler } from '../api/caip-admin.js';
import { createSchedulerTickHandler } from '../api/caip-scheduler-tick.js';
import { listActions } from '../api/_lib/auditLog.js';
import { archivedAnalysis, saveAnalysis } from '../api/_lib/caipAnalyses.js';
import { analysesFor, scheduleStatus } from '../api/_lib/caipAnalysisIndex.js';
import { createCaipScheduler } from '../api/_lib/caipScheduler.js';
import {
  LAST_MONTH, MONTH, clearAnalyses, fakeOpenAI, loadContext, publishBothMonths, statementsDuring, subscribe,
} from './helpers/analyses.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const ENVIRONMENT = { OPENAI_KEY: 'sk-live-secret', OPENAI_MODEL: 'gpt-6.2-sol', OPENAI_REASONING_EFFORT: 'medium' };
const FIGURES = [{ key: 'dnaPct', value: 6.5, percentile: 80 }];

let db;
let admin;
before(async () => {
  Object.assign(process.env, ENVIRONMENT);
  db = await createTestDatabase();
  await publishBothMonths(db);
  admin = await signedInBrowser(db, 'an.admin@nhs.net', 'admin');
});
beforeEach(() => clearAnalyses(db));

/** The endpoint with everything outside the database replaced. */
function start({ loadLatestMonth = async () => ({ id: '2026-10', label: MONTH }) } = {}) {
  const openai = fakeOpenAI();
  const sent = [];
  const usage = {
    popularPractices: async (_, { limit }) => [
      { odsCode: 'A00001', practiceName: 'A00001 SURGERY', views: 90 }, { odsCode: 'C00003', practiceName: 'C00003 SURGERY', views: 40 },
    ].slice(0, limit),
    recordAnalysis: async () => {},
  };
  const scheduler = createCaipScheduler({
    env: ENVIRONMENT, fetchImpl: openai.fetchImpl, send: async (message) => { sent.push(message); },
    appUrl: 'https://caip.app', loadContext, loadLatestMonth, usage, emailGapMs: 0,
  });
  const handler = createCaipAdminHandler({ scheduler, loadLatestMonth, usage });
  return {
    handler, scheduler, openai, sent,
    get: (view, browser = admin) => browser.call(handler, { query: { view } }),
    post: (body, browser = admin) => browser.call(handler, { method: 'POST', body }),
  };
}

const save = (odsCode, month, details = {}) => saveAnalysis(db, {
  odsCode, practiceName: `${odsCode} SURGERY`, month, analysis: 'text', evidence: FIGURES,
  promptVersion: '2.2', model: null, source: 'dashboard', ...details,
});
const audit = async () => (await listActions(db)).map(({ by, action, target, detail }) => [by, action, target, detail]);

test('only an administrator can see or change anything', async () => {
  const h = start();
  const someone = await signedInBrowser(db, 'someone@nhs.net');
  for (const [browser, status] of [[createBrowser(), 401], [someone, 403]]) {
    assert.equal((await h.get('analyses', browser)).status, status);
    assert.equal((await h.get('runs', browser)).status, status);
    assert.equal((await h.post({ action: 'delete-everything' }, browser)).status, status);
  }
  for (const request of [{ query: { view: 'toString' } }, { query: {} }, { method: 'POST', body: { action: 'toString' } }, { method: 'POST' }]) {
    assert.equal((await admin.call(h.handler, request)).status, 400);
  }
  assert.equal((await admin.call(h.handler, { method: 'DELETE' })).status, 405);
});

test('the Analyses section is given the model, the months and every analysis, but never the key', async () => {
  await save('A00001', MONTH, { source: 'scheduled' });
  await save('B00002', LAST_MONTH);
  const { status, body, headers } = await start().get('analyses');
  assert.equal(status, 200);
  assert.equal(headers['cache-control'], 'private, no-store');
  assert.deepEqual([body.ai.onDemand.model, body.ai.onDemand.reasoningEffort, body.ai.scheduled.completionWindow, body.ai.apiKeyConfigured], ['gpt-6.2-sol', 'medium', '8h', true]);
  assert.doesNotMatch(JSON.stringify(body), /sk-live-secret/);
  assert.equal(body.latestMonth, MONTH);
  assert.deepEqual(body.months.map(({ month, count, scheduled, archived }) => [month, count, scheduled, archived]), [[MONTH, 1, 1, 0], [LAST_MONTH, 1, 0, 0]]);
  assert.deepEqual(body.analyses.map(({ odsCode, month, promptVersion }) => [odsCode, month, promptVersion]), [['B00002', LAST_MONTH, '2.2'], ['A00001', MONTH, '2.2']]);
});

test('if the site’s data cannot be read, the sections still open and say so', async () => {
  const h = start({ loadLatestMonth: async () => { throw new Error('caip.app answered 503'); } });
  for (const view of ['analyses', 'runs']) {
    const { status, body } = await h.get(view);
    assert.deepEqual([status, body.latestMonth, body.latestMonthProblem], [200, null, 'caip.app answered 503']);
  }
});

test('one month can be archived or deleted, pages change at once, and both are recorded', async () => {
  const h = start();
  await save('A00001', LAST_MONTH, { evidence: [] });
  await save('B00002', LAST_MONTH);
  await save('C00003', 'August 2026');
  await db.query("INSERT INTO app.analyses (ods_code, practice_name, analysis, source) VALUES ('D00005', 'No month', 'text', 'dashboard')");
  assert.equal((await analysesFor('A00001', MONTH)).saved.month, LAST_MONTH);

  assert.deepEqual((await h.post({ action: 'archive-month', month: LAST_MONTH })).body, { archived: 2 });
  assert.ok((await archivedAnalysis(db, 'B00002', LAST_MONTH)).evidence.length > 0);
  const { saved, previous } = await analysesFor('A00001', MONTH);
  assert.deepEqual([saved, previous.month], [null, LAST_MONTH]);

  assert.deepEqual((await h.post({ action: 'delete-month', month: 'August 2026' })).body, { deleted: 1 });
  assert.deepEqual((await h.post({ action: 'delete-month', month: null })).body, { deleted: 1 });
  for (const body of [{ action: 'archive-month', month: null }, { action: 'archive-month' }, { action: 'delete-month' }, { action: 'delete-month', month: 'next month' }]) {
    assert.equal((await h.post(body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(await audit(), [
    ['an.admin@nhs.net', 'Deleted a month of analyses', 'No month recorded', { analyses: 1 }],
    ['an.admin@nhs.net', 'Deleted a month of analyses', 'August 2026', { analyses: 1 }],
    ['an.admin@nhs.net', 'Archived a month of analyses', LAST_MONTH, { analyses: 2 }],
  ]);
});

test('one practice’s analysis, or every one, can be deleted', async () => {
  const h = start();
  await save('A00001', MONTH);
  await save('B00002', MONTH);
  await save('C00003', MONTH);
  await analysesFor('A00001', MONTH);
  assert.deepEqual((await h.post({ action: 'delete-analysis', odsCode: 'A00001' })).body, { deleted: 1 });
  assert.equal((await analysesFor('A00001', MONTH)).saved, null);
  assert.deepEqual((await h.post({ action: 'delete-analysis', odsCode: 'A00001' })).body, { deleted: 0 });
  assert.equal((await h.post({ action: 'delete-analysis', odsCode: '%' })).status, 400);
  assert.deepEqual((await h.post({ action: 'delete-everything' })).body, { deleted: 2 });
  assert.deepEqual((await audit()).map(([, ...rest]) => rest), [
    ['Deleted every analysis', null, { analyses: 2 }], ['Deleted an analysis', 'A00001', {}],
  ]);
});

test('a monthly run can be started, checked, cancelled and seen', async () => {
  const h = start();
  await save('B00002', LAST_MONTH);
  const jo = await subscribe(db, 'jo@nhs.net', 'A00001');
  await subscribe(db, 'sam@nhs.net', 'A00001');

  const before = (await h.get('runs')).body;
  assert.deepEqual([before.latestMonth, before.savedAnalyses, before.runs, before.jobs], [MONTH, 1, [], []]);
  assert.deepEqual(before.mostViewed.map(({ odsCode }) => odsCode), ['A00001', 'C00003']);

  for (const body of [{ month: 'Oct 26' }, { month: MONTH, popularCount: 501 }, { month: MONTH, popularCount: 1.5 }, { month: MONTH, popularCount: '5' }]) {
    assert.equal((await h.post({ action: 'start-run', ...body })).status, 400, JSON.stringify(body));
  }
  const started = await h.post({ action: 'start-run', month: MONTH, popularCount: 2 });
  assert.deepEqual([started.status, started.body.run.practiceCount, started.body.run.popularCount, started.body.run.archivedAnalyses], [200, 2, 1, 1]);
  const again = await h.post({ action: 'start-run', month: MONTH });
  assert.deepEqual([again.status, again.body.error], [409, 'A run for October 2026 has already been started (running). Tick “Run again” to replace it.']);

  assert.equal((await h.post({ action: 'check-run' })).body.progress.submitted, 2);
  h.openai.finish('A00001');
  assert.equal((await h.post({ action: 'check-run' })).body.progress.emailed, 2);

  const { body } = await h.get('runs');
  assert.deepEqual([body.runs[0].status, body.runs[0].startedBy, body.runs[0].counts], ['running', 'an.admin@nhs.net', { completed: 1, submitted: 1 }]);
  assert.deepEqual(body.jobs.map(({ odsCode, status, reason, emailsSent }) => [odsCode, status, reason, emailsSent]), [
    ['A00001', 'completed', 'scheduled', 2], ['C00003', 'submitted', 'popular', 0],
  ]);
  assert.equal('evidence' in body.jobs[0], false);
  const [practice] = body.practices;
  assert.deepEqual([practice.odsCode, practice.lastMonth, practice.subscribers.map(({ email }) => email)], ['A00001', MONTH, ['jo@nhs.net', 'sam@nhs.net']]);
  assert.doesNotMatch(JSON.stringify(body), /sk-live-secret|unsubscribe/i);

  const cancelled = await h.post({ action: 'cancel-run', runId: body.runs[0].id });
  assert.deepEqual(cancelled.body, { cancelledJobs: 1 });
  assert.equal((await h.post({ action: 'cancel-run', runId: body.runs[0].id })).status, 404);
  assert.equal((await h.post({ action: 'cancel-run', runId: '../x' })).status, 404);

  assert.equal((await h.post({ action: 'remove-subscriber', id: jo })).status, 200);
  assert.equal((await h.get('runs')).body.practices[0].subscribers.length, 1);
  assert.equal((await scheduleStatus('A00001')).scheduled, true);
  assert.equal((await h.post({ action: 'remove-subscriber', id: 'x' })).status, 400);
  assert.equal((await h.post({ action: 'remove-subscriber', id: '00000000-0000-4000-8000-000000000000' })).status, 404);

  const log = await audit();
  assert.deepEqual(log.map(([, action, target]) => [action, target]), [
    ['Removed a monthly analysis subscriber', 'A00001'], ['Cancelled the monthly analyses', MONTH], ['Started the monthly analyses', MONTH],
  ]);
  assert.doesNotMatch(JSON.stringify(log.map(([, ...rest]) => rest)), /@/, 'no subscriber is named in the log');
});

test('a failed analysis can be tried again', async () => {
  const h = start();
  await subscribe(db, 'jo@nhs.net', 'A00001');
  const { body: { run } } = await h.post({ action: 'start-run', month: MONTH });
  await h.post({ action: 'check-run' });
  h.openai.finish('A00001', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } });
  await h.post({ action: 'check-run' });
  assert.equal((await h.get('runs')).body.jobs[0].status, 'failed');

  assert.equal((await h.post({ action: 'retry-job', runId: run.id, odsCode: 'A00001' })).status, 200);
  assert.equal((await h.get('runs')).body.jobs[0].status, 'queued');
  assert.equal((await h.post({ action: 'retry-job', runId: run.id, odsCode: 'B00002' })).status, 404);
  assert.deepEqual((await audit())[0], ['an.admin@nhs.net', 'Tried a monthly analysis again', 'A00001', {}]);
});

test('something unexpected is logged, and described in general terms', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = start();
  h.scheduler.startRun = async () => { throw new Error('relation "secret" does not exist'); };
  const result = await h.post({ action: 'start-run', month: MONTH });
  assert.equal(result.status, 500);
  assert.doesNotMatch(result.body.error, /relation/);
});

test('the timer needs CRON_SECRET if there is one, and leaves the database alone when no run is going', async (t) => {
  t.mock.method(console, 'log', () => {});
  const h = start();
  const tick = createSchedulerTickHandler({ scheduler: h.scheduler });
  const call = (authorization) => createBrowser().call(tick, { headers: { authorization } });

  process.env.CRON_SECRET = 's3cret';
  try {
    for (const authorization of [undefined, 'Bearer nope', 'Bearer s3cret!', 's3cret']) assert.equal((await call(authorization)).status, 401);
    assert.deepEqual((await call('Bearer s3cret')).body, { idle: true });
  } finally {
    delete process.env.CRON_SECRET;
  }
  assert.equal(await statementsDuring(db, async () => assert.deepEqual((await call()).body, { idle: true })), 0);

  await subscribe(db, 'jo@nhs.net', 'A00001');
  await h.post({ action: 'start-run', month: MONTH });
  assert.equal((await call()).body.submitted, 1);
  h.openai.finish('A00001');
  assert.equal((await call()).body.emailed, 1);
  assert.deepEqual((await call()).body, { idle: true });
  assert.equal((await createBrowser().call(tick, { method: 'DELETE' })).status, 405);
});

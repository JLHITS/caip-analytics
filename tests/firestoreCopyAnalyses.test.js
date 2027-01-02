import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { archiveAnalyses, archivedAnalysis, listAnalyses, saveAnalysis, savedAnalysis } from '../api/_lib/caipAnalyses.js';
import { joinRun, jobsInFull, runsInFull } from '../api/_lib/caipRunStore.js';
import { createCaipScheduler } from '../api/_lib/caipScheduler.js';
import { listActiveSubscriptions, unsubscribe } from '../api/_lib/caipScheduleStore.js';
import { ANALYSIS_COLLECTIONS } from '../scripts/firestore-copy/analyses.js';
import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';
import { ANALYSIS_TEXT, LAST_MONTH, MONTH, clearAnalyses, fakeOpenAI, loadContext, publishBothMonths, subscribe } from './helpers/analyses.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const OWNER = 'jason.gomez@nhs.net';
const FIGURES = [{ key: 'dnaPct', value: 9.25, percentile: 99 }];
const TABLES = ['analysis_subscriptions', 'analyses', 'archived_analyses', 'analysis_runs', 'analysis_jobs', 'analysis_emails', 'retired_documents'];

let db;
before(async () => {
  db = await createTestDatabase();
  await publishBothMonths(db);
});
beforeEach(async () => {
  await clearAnalyses(db);
  await db.exec('TRUNCATE app.retired_documents');
});

const everything = async () => {
  const { rows } = await db.query(TABLES.map((name) => (
    `SELECT '${name}' AS name, to_jsonb(held) AS row FROM app.${name} AS held`
  )).join(' UNION ALL ') + ' ORDER BY 1, 2');
  return rows;
};

/**
 * Copy documents, given as `{ id, ...fields }`. Every copy here is made twice, and
 * the second must change nothing. Returns how many documents were left out, having
 * checked that each of the others is held, as the script does.
 */
async function copy(name, documents) {
  const { held, save } = ANALYSIS_COLLECTIONS.find(({ collection, group }) => (collection ?? group) === name);
  const given = documents.map(({ id, path = `${name}/${id}`, ...data }) => ({ id, path, data }));
  const leftOut = (await save(db, given)) || 0;
  const first = await everything();
  await save(db, given);
  assert.deepEqual(await everything(), first, `copying ${name} again changed something`);
  const { rows: [{ count }] } = await db.query(`SELECT count(*) AS count FROM ${held}`);
  assert.ok(count >= documents.length - leftOut, `${name}: ${count} rows for ${documents.length} documents`);
  return leftOut;
}

// The documents as the old version wrote them -------------------------------------

/** at('02T13:09') is 2 December 2026, 13:09. */
const at = (text) => new Date(`2026-12-${text}:00Z`);
const later = (minutes) => new Date(Date.now() + minutes * 60_000);

const nameOf = (email, odsCode) => createHash('sha256').update(`${email.toLowerCase()}|${odsCode}`).digest('hex').slice(0, 40);
const tokenOf = (email, odsCode) => createHash('sha256').update(`token ${email} ${odsCode}`).digest('hex').slice(0, 48);

/** A document without some of its fields, as an earlier version wrote it. */
const without = (document, ...fields) => Object.fromEntries(Object.entries(document).filter(([field]) => !fields.includes(field)));

const subscription = (email, odsCode, details = {}) => ({
  id: nameOf(email, odsCode),
  email,
  odsCode,
  practiceName: `${odsCode} SURGERY`,
  status: 'active',
  codeHash: null,
  codeExpiresAt: null,
  codeAttempts: 0,
  codeSentAt: at('02T14:00'),
  unsubscribeToken: tokenOf(email, odsCode),
  createdAt: at('02T14:00'),
  confirmedAt: at('02T14:05'),
  cancelledAt: null,
  updatedAt: at('02T14:05'),
  ...details,
});

const analysis = (odsCode, details = {}) => ({
  id: `${odsCode}_entire_timeframe`,
  odsCode,
  practiceName: `${odsCode} SURGERY`,
  month: MONTH,
  cacheKey: 'entire_timeframe',
  scope: 'entire_timeframe',
  analysis: ANALYSIS_TEXT,
  generatedAt: at('03T10:00'),
  promptVersion: PROMPT_VERSION,
  ...details,
});

const archived = (odsCode, details = {}) => ({
  id: `${odsCode}_2026-09`,
  odsCode,
  practiceName: `${odsCode} SURGERY`,
  month: LAST_MONTH,
  analysis: 'september',
  generatedAt: new Date('2026-11-10T10:00:00Z'),
  promptVersion: '2.1',
  source: 'dashboard',
  model: null,
  evidence: FIGURES,
  archivedAt: at('02T22:00'),
  archivedByRun: '2026-10-first',
  ...details,
});

const run = (id, details = {}) => ({
  id,
  runId: id,
  month: MONTH,
  monthId: '2026-10',
  status: 'completed',
  force: false,
  triggeredBy: OWNER,
  createdAt: at('03T09:00'),
  updatedAt: at('03T17:00'),
  completedAt: at('03T17:00'),
  deletedAnalyses: 90,
  archivedAnalyses: 85,
  practiceCount: 86,
  scheduledPracticeCount: 61,
  popularPracticeCount: 25,
  popularRequested: 40,
  subscriberCount: 46,
  model: 'gpt-6.2-astra',
  reasoningEffort: 'high',
  maxOutputTokens: 25000,
  completionWindow: '8h',
  counts: { completed: 86 },
  emailsSent: 46,
  emailsFailed: 0,
  usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, reasoningTokens: 0 },
  summaryEmailedAt: at('03T17:01'),
  lastError: null,
  ...details,
});

const job = (runId, odsCode, details = {}) => ({
  id: odsCode,
  path: `caipScheduleRuns/${runId}/jobs/${odsCode}`,
  odsCode,
  practiceName: `${odsCode} SURGERY`,
  entityType: 'practice',
  reason: 'scheduled',
  pcnName: 'A PCN',
  icbName: 'AN ICB',
  status: 'completed',
  attempts: 1,
  generationAttempts: 0,
  responseId: `resp_${odsCode}`,
  completionWindow: '8h',
  windowFallback: false,
  submittedAt: at('03T09:15'),
  completedAt: at('03T12:00'),
  leaseUntil: null,
  error: null,
  usage: { inputTokens: 4000, cachedInputTokens: 0, outputTokens: 2500, reasoningTokens: 1500 },
  evidence: FIGURES,
  reused: false,
  notifiedSubscriptionIds: [],
  notifyAttempts: 1,
  emailFailures: [],
  notifiedAt: at('03T12:01'),
  createdAt: at('03T09:00'),
  updatedAt: at('03T12:01'),
  ...details,
});

/** The new scheduler, with a stand-in for everything outside the database. */
function scheduler({ openai = fakeOpenAI(), month = { id: '2026-10', label: MONTH } } = {}) {
  const sent = [];
  return {
    openai,
    sent,
    addresses: () => sent.map(({ to }) => to).filter((to) => to !== OWNER).sort(),
    ...createCaipScheduler({
      env: { OPENAI_KEY: 'sk-test', OPENAI_MODEL: 'gpt-6.2-astra' },
      fetchImpl: openai.fetchImpl,
      send: async (message) => { sent.push(message); },
      appUrl: 'https://caip.app',
      loadContext,
      loadLatestMonth: async () => month,
      usage: { popularPractices: async () => [], recordAnalysis: async () => {} },
      emailGapMs: 0,
    }),
  };
}

// Subscriptions -------------------------------------------------------------------

test('everyone keeps their monthly emails, and the links in those already sent still work', async () => {
  const documents = [
    subscription('Jo.Bloggs@nhs.net', 'A00001'),
    subscription('sam@nhs.net', 'PCN-U00001', {
      status: 'pending', confirmedAt: null, codeHash: 'f'.repeat(64), codeExpiresAt: at('02T14:15'), codeAttempts: 2,
    }),
    subscription('pat@nhs.net', 'A00001', { status: 'cancelled', cancelledAt: at('05T08:00'), updatedAt: at('05T08:00') }),
  ];
  const unusable = [
    { id: 'empty' },
    { ...subscription('lee@nhs.net', 'A00001'), unsubscribeToken: null },
    { ...subscription('kim@nhs.net', 'A00001'), status: 'somehow' },
  ];
  assert.equal(await copy('caipScheduleSubscriptions', [...documents, ...unusable]), 3);

  const { rows } = await db.query(`
    SELECT email, ods_code, practice_name, status, unsubscribe_token, code_hash, created_at, confirmed_at, cancelled_at, code_sent_at
    FROM app.analysis_subscriptions ORDER BY email
  `);
  assert.deepEqual(rows.map((row) => Object.values(row)), [
    ['jo.bloggs@nhs.net', 'A00001', 'A00001 SURGERY', 'active', tokenOf('Jo.Bloggs@nhs.net', 'A00001'), null, at('02T14:00'), at('02T14:05'), null, at('02T14:00')],
    ['pat@nhs.net', 'A00001', 'A00001 SURGERY', 'cancelled', tokenOf('pat@nhs.net', 'A00001'), null, at('02T14:00'), at('02T14:05'), at('05T08:00'), at('02T14:00')],
    ['sam@nhs.net', 'PCN-U00001', 'PCN-U00001 SURGERY', 'pending', tokenOf('sam@nhs.net', 'PCN-U00001'), null, at('02T14:00'), null, null, at('02T14:00')],
  ]);
  assert.deepEqual((await listActiveSubscriptions(db)).map(({ email }) => email), ['jo.bloggs@nhs.net']);

  // Jo leaves, using a link in an email sent by the old version. Copying again must not sign Jo up again.
  assert.equal((await unsubscribe(db, documents[0].unsubscribeToken)).odsCode, 'A00001');
  await copy('caipScheduleSubscriptions', documents);
  assert.deepEqual(await listActiveSubscriptions(db), []);

  // A change made on the old version after that does count.
  await copy('caipScheduleSubscriptions', [{ ...documents[1], status: 'active', confirmedAt: later(1), updatedAt: later(1) }]);
  assert.deepEqual((await listActiveSubscriptions(db)).map(({ email }) => email), ['sam@nhs.net']);
});

test('an active subscription without its dates is not mistaken for one that was never confirmed', async () => {
  const undated = subscription('jo@nhs.net', 'A00001', { codeSentAt: undefined, confirmedAt: undefined, updatedAt: undefined });
  assert.equal(await copy('caipScheduleSubscriptions', [undated]), 0);
  assert.deepEqual((await listActiveSubscriptions(db)).map(({ confirmedAt }) => confirmedAt), [undated.createdAt]);
});

// Analyses --------------------------------------------------------------------------

test('the analysis on every page is copied, and anything no page shows is kept as it was', async () => {
  const documents = [
    analysis('A00001'),
    analysis('PCN-U00001', { source: 'scheduled', model: 'gpt-6.2-astra', runId: '2026-10-first', evidence: FIGURES }),
    analysis('PCN-U', { month: 'a while ago', promptVersion: undefined, practiceName: '' }),
    analysis('B00002', { id: 'B00002_September_2026', month: LAST_MONTH, cacheKey: LAST_MONTH, scope: 'month', promptVersion: '1.0' }),
    analysis('B00002', { id: 'B00002_entire_timeframe', analysis: ' ' }),
    analysis('C00003', { id: 'written-by-hand' }),
  ];
  assert.equal(await copy('caip-analyses', documents), 0);

  const common = { analysis: ANALYSIS_TEXT, month: MONTH, promptVersion: PROMPT_VERSION, generatedAt: at('03T10:00') };
  assert.deepEqual(await savedAnalysis(db, 'A00001'), {
    ...common, odsCode: 'A00001', practiceName: 'A00001 SURGERY', evidence: [], model: null, source: 'dashboard',
  });
  assert.deepEqual(await savedAnalysis(db, 'PCN-U00001'), {
    ...common, odsCode: 'PCN-U00001', practiceName: 'PCN-U00001 SURGERY', evidence: FIGURES, model: 'gpt-6.2-astra', source: 'scheduled',
  });
  assert.deepEqual(await savedAnalysis(db, 'PCN-U'), {
    ...common, odsCode: 'PCN-U', practiceName: 'PCN-U', month: null, promptVersion: null, evidence: [], model: null, source: 'dashboard',
  });
  const { rows } = await db.query("SELECT id, data ->> 'scope' AS scope FROM app.retired_documents WHERE collection = 'caip-analyses'");
  assert.deepEqual(Object.fromEntries(rows.map(({ id, scope }) => [id, scope])), {
    B00002_September_2026: 'month', B00002_entire_timeframe: 'entire_timeframe', 'written-by-hand': 'entire_timeframe',
  });
});

test('copying again brings in a newer analysis but never takes one away', async () => {
  await copy('caip-analyses', [analysis('A00001'), analysis('B00002')]);
  await saveAnalysis(db, {
    odsCode: 'A00001', practiceName: 'A00001 SURGERY', month: MONTH, analysis: 'written here since', promptVersion: PROMPT_VERSION, source: 'dashboard',
  });
  await copy('caip-analyses', [analysis('A00001'), analysis('B00002', { analysis: 'written there since', generatedAt: at('20T10:00') })]);
  assert.equal((await savedAnalysis(db, 'A00001')).analysis, 'written here since');
  assert.equal((await savedAnalysis(db, 'B00002')).analysis, 'written there since');
});

test('an analysis that has been archived since, on either side, does not go back on its page', async () => {
  await copy('caip-analyses', [analysis('A00001'), analysis('B00002')]);
  await archiveAnalyses(db, { except: 'November 2026' });
  assert.equal(await copy('caip-analyses', [analysis('A00001'), analysis('B00002')]), 2);
  assert.deepEqual(await listAnalyses(db), []);
  assert.equal((await archivedAnalysis(db, 'A00001', MONTH)).analysis, ANALYSIS_TEXT);

  // One written again afterwards belongs on its page.
  await copy('caip-analyses', [analysis('A00001', { analysis: 'again', generatedAt: later(1) })]);
  assert.equal((await savedAnalysis(db, 'A00001')).analysis, 'again');
  await copy('caip-analysis-history', [archived('A00001', { id: 'A00001_2026-10', month: MONTH, analysis: 'again', archivedAt: later(2) })]);
  assert.equal(await savedAnalysis(db, 'A00001'), undefined);
  assert.equal((await archivedAnalysis(db, 'A00001', MONTH)).analysis, 'again');
});

test('earlier months’ analyses are copied with the figures they were written from', async () => {
  const documents = [
    archived('A00001'),
    archived('PCN-U00001', { source: 'scheduled', model: 'gpt-6.2-astra', generatedAt: null, promptVersion: null, evidence: undefined }),
  ];
  const unusable = [archived('B00002', { month: 'a while ago' }), archived('C00003', { analysis: undefined })];
  assert.equal(await copy('caip-analysis-history', [...documents, ...unusable]), 2);
  const common = { month: LAST_MONTH, analysis: 'september' };
  assert.deepEqual(await archivedAnalysis(db, 'A00001', LAST_MONTH), {
    ...common, odsCode: 'A00001', practiceName: 'A00001 SURGERY', evidence: FIGURES, promptVersion: '2.1', model: null,
    source: 'dashboard', generatedAt: new Date('2026-11-10T10:00:00Z'),
  });
  assert.deepEqual(await archivedAnalysis(db, 'PCN-U00001', LAST_MONTH), {
    ...common, odsCode: 'PCN-U00001', practiceName: 'PCN-U00001 SURGERY', evidence: [], promptVersion: null, model: 'gpt-6.2-astra',
    source: 'scheduled', generatedAt: null,
  });

  // The same month can be archived twice. The later one stands.
  await copy('caip-analysis-history', [archived('A00001', { analysis: 'earlier', archivedAt: at('01T00:00') })]);
  assert.equal((await archivedAnalysis(db, 'A00001', LAST_MONTH)).analysis, 'september');
  await copy('caip-analysis-history', [archived('A00001', { analysis: 'later', archivedAt: at('09T00:00') })]);
  assert.equal((await archivedAnalysis(db, 'A00001', LAST_MONTH)).analysis, 'later');
});

// Runs --------------------------------------------------------------------------------

test('finished runs stay finished, with what was recorded about them', async () => {
  // The first version of the monthly runs recorded less.
  const first = without(
    run('2026-10-a', { status: 'superseded', createdAt: at('02T14:00'), completedAt: null, cancelledAt: at('03T09:00'), cancelledBy: OWNER }),
    'force', 'archivedAnalyses', 'scheduledPracticeCount', 'popularPracticeCount', 'popularRequested',
  );
  assert.equal(await copy('caipScheduleRuns', [
    first,
    run('2026-10-b', { force: true }),
    run('2026-09-c', { month: LAST_MONTH, status: 'cancelled', completedAt: null, cancelledAt: at('01T12:00'), createdAt: at('01T09:00'), triggeredBy: 'gone@nhs.net' }),
    run('2026-08-d', { month: 'August 2026', status: undefined, completedAt: undefined, createdAt: at('01T08:00'), updatedAt: at('01T08:30') }),
    run('broken', { month: undefined }),
  ]), 1);

  const { rows } = await db.query(`
    SELECT run.id, month, status, forced, starter.email AS starter, ender.email AS ender, started_at, ended_at, popular_requested, archived_analyses
    FROM app.analysis_runs AS run LEFT JOIN app.users AS starter ON starter.id = started_by LEFT JOIN app.users AS ender ON ender.id = ended_by
    ORDER BY started_at DESC
  `);
  assert.deepEqual(rows.map((row) => Object.values(row)), [
    ['2026-10-b', '2026-10-01', 'completed', true, OWNER, null, at('03T09:00'), at('03T17:00'), 40, 85],
    ['2026-10-a', '2026-10-01', 'superseded', false, OWNER, OWNER, at('02T14:00'), at('03T09:00'), 0, 90],
    ['2026-09-c', '2026-09-01', 'cancelled', false, null, null, at('01T09:00'), at('01T12:00'), 40, 85],
    ['2026-08-d', '2026-08-01', 'completed', false, OWNER, null, at('01T08:00'), at('01T08:30'), 40, 85],
  ]);

  const site = scheduler();
  assert.equal((await site.advance()).idle, true);
  await assert.rejects(site.startRun({ month: MONTH }), /already been started \(completed\)/);
  assert.deepEqual([site.sent.length, site.openai.created.length], [0, 0]);
});

test('a run may move on between copies, but nothing done here is undone', async () => {
  const going = run('2026-10-a', { status: 'running', completedAt: null, updatedAt: at('03T09:30'), summaryEmailedAt: null });
  const statuses = async () => Object.fromEntries((await runsInFull(db, { limit: 9 })).map(({ id, status }) => [id, status]));
  await copy('caipScheduleRuns', [going]);
  await copy('jobs', [job('2026-10-a', 'A00001', { status: 'submitted', updatedAt: at('03T09:15') })]);
  assert.deepEqual(await statuses(), { '2026-10-a': 'running' });

  // It finishes on the old version, and is then run again there.
  const finished = run('2026-10-a');
  await copy('caipScheduleRuns', [finished]);
  assert.deepEqual(await statuses(), { '2026-10-a': 'completed' });
  const again = [
    run('2026-10-b', { force: true, createdAt: at('04T09:00'), completedAt: at('04T17:00') }),
    { ...finished, status: 'superseded', cancelledAt: at('04T09:00') },
  ];
  await copy('caipScheduleRuns', again);
  assert.deepEqual(await statuses(), { '2026-10-b': 'completed', '2026-10-a': 'superseded' });

  // A practice joins it here, which sets it going again.
  await joinRun(db, '2026-10-b', { odsCode: 'C00003', practiceName: 'C00003 SURGERY' });
  await copy('caipScheduleRuns', again);
  assert.deepEqual(await statuses(), { '2026-10-b': 'running', '2026-10-a': 'superseded' });
  // And it is cancelled here.
  await scheduler().cancelRun('2026-10-b', {});
  await copy('caipScheduleRuns', again);
  assert.deepEqual(await statuses(), { '2026-10-b': 'cancelled', '2026-10-a': 'superseded' });
});

test('if a month somehow had two live runs, the newer one has its place', async () => {
  await copy('caipScheduleRuns', [run('2026-10-a', { createdAt: at('03T09:00') }), run('2026-10-b', { createdAt: at('03T10:00') })]);
  assert.deepEqual((await runsInFull(db, { limit: 9 })).map(({ id, status }) => [id, status]), [['2026-10-b', 'completed'], ['2026-10-a', 'superseded']]);
});

// Jobs, and who has been emailed --------------------------------------------------------

const jo = nameOf('jo@nhs.net', 'A00001');
const sam = nameOf('sam@nhs.net', 'A00001');
const pat = nameOf('pat@nhs.net', 'B00002');
const copySubscribers = () => copy('caipScheduleSubscriptions', [
  subscription('jo@nhs.net', 'A00001'), subscription('sam@nhs.net', 'A00001'), subscription('pat@nhs.net', 'B00002'),
]);

test('a run’s jobs and its emails are copied, whichever version wrote them', async () => {
  await copySubscribers();
  await copy('caipScheduleRuns', [run('2026-10-a')]);
  const first = without(job('2026-10-a', 'A00001', {
    windowFallback: true, notifiedSubscriptionIds: [jo], notifyAttempts: 3, emailFailures: [{ subscriptionId: sam, error: 'mailbox full' }],
  }), 'reason', 'evidence', 'reused', 'entityType');
  assert.equal(await copy('jobs', [
    first,
    job('2026-10-a', 'B00002', { reused: true, responseId: null, submittedAt: null, usage: null, notifiedSubscriptionIds: [pat, pat, 'unknown'] }),
    job('2026-10-a', 'C00003', { reason: 'popular', windowFallback: true, windowError: 'not offered' }),
    job('2026-10-a', 'D00005', { status: 'failed', error: 'It ran out of tokens.', pcnName: '', icbName: '' }),
    job('gone', 'A00001'),
    { ...job('2026-10-a', 'A00001'), path: 'somethingElse/2026-10-a/jobs/A00001' },
  ]), 2);

  const jobs = Object.fromEntries((await jobsInFull(db, '2026-10-a')).map((row) => [row.odsCode, row]));
  assert.deepEqual(Object.values(jobs).map((row) => [row.odsCode, row.reason, row.status, row.reused, row.windowError, row.emailsSent, row.emailsFailed]), [
    ['D00005', 'scheduled', 'failed', false, null, 0, 0],
    ['A00001', 'scheduled', 'completed', false, 'no reason was recorded.', 1, 1],
    ['B00002', 'scheduled', 'completed', true, null, 1, 0],
    ['C00003', 'popular', 'completed', false, 'not offered', 0, 0],
  ]);
  assert.equal(jobs.D00005.error, 'It ran out of tokens.');
  assert.deepEqual([jobs.A00001.submittedAt, jobs.A00001.completedAt], [at('03T09:15'), at('03T12:00')]);
  const [{ inputTokens, outputTokens, emailsSent, emailsFailed }] = await runsInFull(db);
  assert.deepEqual([inputTokens, outputTokens, emailsSent, emailsFailed], [12000, 7500, 2, 1]);
});

test('a run that was under way carries on, and nobody is emailed what they have had', async () => {
  await copySubscribers();
  await copy('caip-analyses', [analysis('A00001', { source: 'scheduled' }), analysis('B00002', { source: 'scheduled' })]);
  await copy('caipScheduleRuns', [run('2026-10-a', { status: 'running', completedAt: null, summaryEmailedAt: null })]);
  const jobs = [
    // Jo has been emailed, and the first attempt at Sam's email failed.
    job('2026-10-a', 'A00001', { status: 'notifying', notifiedSubscriptionIds: [jo], emailFailures: [{ subscriptionId: sam, error: 'try later' }], notifiedAt: null }),
    job('2026-10-a', 'B00002', { notifiedSubscriptionIds: [pat] }),
    // OpenAI is still writing this one.
    job('2026-10-a', 'PCN-U00001', { status: 'submitted', responseId: 'resp_old', completedAt: null, usage: null, notifyAttempts: 0, notifiedAt: null, submittedAt: new Date() }),
  ];
  await copy('jobs', jobs);
  await subscribe(db, 'lee@nhs.net', 'PCN-U00001');

  const openai = fakeOpenAI();
  openai.breakWith((path) => path.endsWith('/resp_old') && { status: 200, body: { id: 'resp_old', model: 'gpt-6.2-astra', ...openai.written('finished') } });
  const site = scheduler({ openai });
  await site.advance();
  assert.deepEqual(site.addresses(), ['lee@nhs.net', 'sam@nhs.net']);
  assert.deepEqual([(await savedAnalysis(db, 'PCN-U00001')).analysis, (await savedAnalysis(db, 'PCN-U00001')).evidence], ['finished', FIGURES]);
  assert.equal((await runsInFull(db))[0].status, 'completed');
  assert.equal(openai.created.length, 0);

  // Copying the old documents again changes none of that, and sends nothing.
  const before = await everything();
  await copy('caipScheduleRuns', [run('2026-10-a', { status: 'running', completedAt: null, summaryEmailedAt: null })]);
  await copy('jobs', jobs);
  assert.deepEqual(await everything(), before);
  await site.advance();
  assert.equal(site.addresses().length, 2);
});

test('nobody who has had a month’s analysis is sent it by another run for that month', async () => {
  await copySubscribers();
  // Pat signed up when it was already saved. Jo was emailed by a run that was then cancelled.
  await copy('caipScheduleSubscriptions', [subscription('pat@nhs.net', 'B00002', { lastEmailedMonth: MONTH })]);
  await copy('caipScheduleRuns', [run('2026-10-a', { status: 'cancelled', completedAt: null, cancelledAt: at('03T13:00') })]);
  await copy('jobs', [job('2026-10-a', 'A00001', { notifiedSubscriptionIds: [jo] })]);

  const site = scheduler();
  await site.startRun({ month: MONTH });
  await site.advance();
  ['A00001', 'B00002'].forEach((code) => site.openai.finish(code));
  await site.advance();
  assert.deepEqual(site.addresses(), ['sam@nhs.net']);
  assert.equal((await runsInFull(db))[0].status, 'completed');
});

test('two runs that emailed the same month to the same people both keep their records', async () => {
  await copySubscribers();
  await copy('caipScheduleRuns', [
    run('2026-10-a', { status: 'superseded', createdAt: at('02T14:00'), cancelledAt: at('03T09:00') }),
    run('2026-10-b', { force: undefined }),
  ]);
  await copy('jobs', [
    job('2026-10-a', 'A00001', { notifiedSubscriptionIds: [jo], emailFailures: [{ subscriptionId: sam, error: 'mailbox full' }], notifyAttempts: 3 }),
    job('2026-10-b', 'A00001', { notifiedSubscriptionIds: [jo, sam] }),
  ]);
  const { rows } = await db.query(`
    SELECT email, edition, run_id, emailed.status FROM app.analysis_emails AS emailed
    JOIN app.analysis_subscriptions AS person ON person.id = subscription_id ORDER BY email, run_id
  `);
  assert.deepEqual(rows.map((row) => Object.values(row)), [
    ['jo@nhs.net', '2026-10', '2026-10-a', 'sent'],
    ['jo@nhs.net', '2026-10-b', '2026-10-b', 'sent'],
    ['sam@nhs.net', '2026-10', '2026-10-b', 'sent'],
  ]);
});

test('what is worked out now is kept as it was', async () => {
  assert.equal(await copy('caipSchedules', [{ id: 'A00001', odsCode: 'A00001', active: true, activeSubscribers: 2, lastRunMonth: MONTH }]), 0);
  assert.equal(await copy('caipScheduleState', [{ id: 'current', runId: '2026-10-a', month: MONTH, updatedAt: at('03T09:00') }]), 0);
});

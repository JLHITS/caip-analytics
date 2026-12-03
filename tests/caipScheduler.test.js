import test from 'node:test';
import assert from 'node:assert/strict';

import { createCaipScheduler } from '../api/_lib/caipScheduler.js';
import { acquireLock } from '../api/_lib/caipScheduleStore.js';
import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';
import { collectPracticeNationalArrays } from '../src/utils/caipAnalysisInputs.js';
import { createFakeFirestore } from './helpers/fakeFirestore.js';

const MONTH = 'October 2026';
const START = Date.UTC(2026, 11, 2, 9, 0);

const ANALYSIS_TEXT = `## Whats working well
- **DNA rate** is low.

## Room for improvement
- The missed call rate is high.

## Actions / Considerations
1. Review telephony capacity.`;

function practice(odsCode, gpName, listSize, gpAppointments) {
  return {
    odsCode,
    gpName,
    pcnCode: 'U00001',
    pcnName: 'Example PCN',
    subICBName: 'Example ICB',
    listSize,
    totalAppointments: gpAppointments * 3,
    staffBreakdown: { gpAppointments, otherStaffAppointments: gpAppointments * 2 },
    bookingWait: { sameDay: gpAppointments, sameDayPct: 35, withinWeekPct: 70 },
    appointmentStatus: { attended: gpAppointments * 3, dna: 120 },
  };
}

const PRACTICES = [
  practice('A81002', 'QUEENS PARK MEDICAL CENTRE', 18000, 3500),
  practice('B82005', 'RIVERSIDE SURGERY', 9000, 2100),
  practice('C83001', 'HILLTOP PRACTICE', 6000, 1500),
];

const context = () => ({
  month: MONTH,
  monthId: '2026-10',
  practiceByOds: new Map(PRACTICES.map(item => [item.odsCode, item])),
  telephonyByOds: new Map(),
  ocByOds: new Map(),
  workforceByOds: new Map(),
  nationalArrays: collectPracticeNationalArrays({ practices: PRACTICES, month: MONTH }),
  nationalUrgency: null,
  history: [],
});

const sub = (email, odsCode, extra = {}) => ({
  email,
  odsCode,
  practiceName: odsCode,
  status: 'active',
  unsubscribeToken: `${email.length}`.padEnd(48, 'a'),
  confirmedAt: new Date(START - 86_400_000),
  ...extra,
});

function seed(extra = {}) {
  return {
    'caipScheduleSubscriptions/s1': sub('jo@nhs.net', 'A81002'),
    'caipScheduleSubscriptions/s2': sub('sam@nhs.net', 'A81002'),
    'caipScheduleSubscriptions/s3': sub('pat@nhs.net', 'B82005'),
    'caipScheduleSubscriptions/s4': sub('old@nhs.net', 'B82005', { status: 'cancelled' }),
    'caipSchedules/A81002': { odsCode: 'A81002', practiceName: 'QUEENS PARK MEDICAL CENTRE', active: true, activeSubscribers: 2 },
    'caipSchedules/B82005': { odsCode: 'B82005', practiceName: 'RIVERSIDE SURGERY', active: true, activeSubscribers: 1 },
    'caipSchedules/E85000': { odsCode: 'E85000', practiceName: 'LAPSED', active: false, activeSubscribers: 0 },
    'caip-analyses/A81002_entire_timeframe': { odsCode: 'A81002', month: 'September 2026', analysis: 'old' },
    'caip-analyses/B82005_entire_timeframe': { odsCode: 'B82005', month: 'September 2026', analysis: 'old' },
    'caip-analyses/C83001_entire_timeframe': { odsCode: 'C83001', month: 'September 2026', analysis: 'old' },
    'usageStatsV3/global': { totalAnalyses: 10, totalChecks: 50 },
    ...extra,
  };
}

/** A stand-in for the OpenAI Responses API. */
function fakeOpenAI({ rejectWindow = false } = {}) {
  const created = [];
  const cancelled = [];
  const states = new Map();
  let failCreate = null;
  const ok = data => ({ ok: true, status: 200, json: async () => data });
  const fetchImpl = async (url, options = {}) => {
    const path = new URL(url).pathname;
    if (options.method === 'POST' && path === '/v1/responses') {
      const body = JSON.parse(options.body);
      if (failCreate) return failCreate(body);
      if (rejectWindow && body.background_options) {
        return { ok: false, status: 400, json: async () => ({ error: { message: 'completion_window unsupported', param: 'background_options.completion_window' } }) };
      }
      const id = `resp_${created.length + 1}`;
      created.push({ id, body });
      states.set(id, { status: 'queued' });
      return ok({ id, status: 'queued' });
    }
    const cancel = path.match(/^\/v1\/responses\/([^/]+)\/cancel$/);
    if (cancel) {
      cancelled.push(cancel[1]);
      return ok({ id: cancel[1], status: 'cancelled' });
    }
    const retrieve = path.match(/^\/v1\/responses\/([^/]+)$/);
    if (retrieve) return ok({ id: retrieve[1], model: 'gpt-6.2-astra', ...states.get(retrieve[1]) });
    throw new Error(`Unexpected request ${options.method || 'GET'} ${url}`);
  };
  const finish = (id, status = 'completed', extra = {}) => states.set(id, {
    status,
    output: status === 'completed' ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: ANALYSIS_TEXT }] }] : [],
    usage: { input_tokens: 4000, output_tokens: 2500, output_tokens_details: { reasoning_tokens: 1500 } },
    ...extra,
  });
  const idFor = ods => created.filter(item => item.body.metadata.ods_code === ods).at(-1)?.id;
  return { fetchImpl, created, cancelled, finish, idFor, setFailCreate: fn => { failCreate = fn; } };
}

function harness({
  initial = seed(),
  latest = { id: '2026-10', label: MONTH },
  env = {},
  openai = fakeOpenAI(),
  loadNews = async () => [],
} = {}) {
  const db = createFakeFirestore(initial);
  const sent = [];
  let clock = START;
  let contextLoads = 0;
  const archiveLoads = [];
  const scheduler = createCaipScheduler({
    getDb: () => db,
    env: { OPENAI_KEY: 'sk-test', OPENAI_MODEL: 'gpt-6.2-astra', OPENAI_REASONING_EFFORT: 'high', ...env },
    now: () => clock,
    fetchImpl: openai.fetchImpl,
    send: async (message) => { sent.push(message); return { id: `email-${sent.length}` }; },
    // The current month feeds prompts; earlier months only work out figures for archived analyses.
    loadContext: async ({ month, includeHistory }) => {
      if (month !== MONTH) {
        archiveLoads.push({ month, includeHistory });
        return { ...context(), month, monthId: '2026-09' };
      }
      contextLoads += 1;
      return context();
    },
    loadNews,
    loadLatestMonth: async () => latest,
    appUrl: 'https://caip.app',
    logger: { error() {}, info() {} },
    emailGapMs: 0,
  });
  return {
    db,
    sent,
    scheduler,
    openai,
    tick: (ms = 15 * 60_000) => { clock += ms; },
    contextLoads: () => contextLoads,
    archiveLoads,
  };
}

const jobs = (h, runId) => Object.fromEntries(h.db.list(`caipScheduleRuns/${runId}/jobs`).map(job => [job.id, job]));

test('confirming a data refresh clears cached analyses and queues one job per scheduled practice', async () => {
  const h = harness();
  const run = await h.scheduler.startRun({ month: MONTH, triggeredBy: 'admin@nhs.net' });

  assert.equal(run.month, MONTH);
  assert.equal(run.status, 'running');
  assert.equal(run.deletedAnalyses, 3);
  assert.equal(run.practiceCount, 2, 'A81002 has two subscribers but is analysed once');
  assert.equal(run.subscriberCount, 3);
  assert.equal(run.model, 'gpt-6.2-astra');
  assert.equal(run.completionWindow, '8h');
  assert.deepEqual(h.db.list('caip-analyses'), []);
  assert.deepEqual(Object.keys(jobs(h, run.runId)).sort(), ['A81002', 'B82005']);
  assert.equal(h.db.get('caipScheduleState/current').runId, run.runId);
});

test('last month’s analyses are archived with the figures they were written from', async () => {
  const kept = [{ key: 'dnaPct', value: 6.5, percentile: 80 }];
  const h = harness({
    initial: seed({
      'caip-analyses/B82005_entire_timeframe': {
        odsCode: 'B82005', practiceName: 'RIVERSIDE SURGERY', month: 'September 2026', analysis: 'scheduled', evidence: kept, source: 'scheduled',
      },
      'caip-analyses/broken': { month: 'September 2026', analysis: 'no code' },
    }),
  });
  const run = await h.scheduler.startRun({ month: MONTH });

  assert.equal(run.archivedAnalyses, 3);
  assert.equal(run.deletedAnalyses, 4, 'everything leaves the cache, even what cannot be archived');
  assert.deepEqual(h.db.list('caip-analyses'), []);
  assert.deepEqual(h.db.list('caip-analysis-history').map(doc => doc.id).sort(), ['A81002_2026-09', 'B82005_2026-09', 'C83001_2026-09']);

  const archived = h.db.get('caip-analysis-history/A81002_2026-09');
  assert.equal(archived.analysis, 'old');
  assert.equal(archived.month, 'September 2026');
  assert.equal(archived.source, 'dashboard');
  assert.equal(archived.archivedByRun, run.runId);
  assert.ok(archived.evidence.length > 0, 'figures are worked out for analyses saved without them');
  assert.ok(archived.evidence.every(entry => Object.keys(entry).sort().join() === 'key,percentile,value'));
  assert.deepEqual(h.db.get('caip-analysis-history/B82005_2026-09').evidence, kept, 'saved figures are kept as they were');
  assert.deepEqual(h.archiveLoads, [{ month: 'September 2026', includeHistory: false }]);
});

test('a run leaves analyses already written from the new month’s data in the cache', async () => {
  const h = harness({
    initial: seed({
      'caip-analyses/C83001_entire_timeframe': {
        odsCode: 'C83001', practiceName: 'HILLTOP PRACTICE', month: MONTH, analysis: 'october', generatedAt: new Date(START - 3_600_000),
      },
    }),
  });
  const run = await h.scheduler.startRun({ month: MONTH });

  assert.equal(run.archivedAnalyses, 2);
  assert.deepEqual(h.db.list('caip-analyses').map(doc => doc.id), ['C83001_entire_timeframe']);
  assert.deepEqual(h.db.list('caip-analysis-history').map(doc => doc.id).sort(), ['A81002_2026-09', 'B82005_2026-09']);
});

test('an administrator can archive or delete one month of cached analyses and leave the rest', async () => {
  const october = (odsCode, practiceName) => ({
    odsCode, practiceName, month: MONTH, analysis: 'october', generatedAt: new Date(START - 3_600_000), source: 'dashboard',
  });
  const h = harness({
    initial: seed({
      'caip-analyses/A81002_entire_timeframe': october('A81002', 'QUEENS PARK MEDICAL CENTRE'),
      'caip-analyses/A81002_August_2026': { odsCode: 'A81002', month: 'August 2026', analysis: 'august' },
      'caip-analyses/legacy': { odsCode: 'D84001', analysis: 'no month' },
    }),
  });

  const before = await h.scheduler.summariseCachedMonths();
  assert.equal(before.latestDataMonth, MONTH);
  assert.equal(before.total, 5);
  assert.deepEqual(before.months.map(group => [group.month, group.count, group.archived]), [
    [MONTH, 1, 0],
    ['September 2026', 2, 0],
    ['August 2026', 1, 0],
    ['', 1, null],
  ]);
  assert.deepEqual(before.comparison, { month: 'September 2026', archived: 0 });

  const archived = await h.scheduler.archiveCachedMonth({ month: 'September 2026', by: 'admin@nhs.net' });
  assert.deepEqual(archived, { month: 'September 2026', archived: 2, cleared: 2 });
  assert.deepEqual(h.db.list('caip-analysis-history').map(doc => doc.id).sort(), ['B82005_2026-09', 'C83001_2026-09']);
  const history = h.db.get('caip-analysis-history/B82005_2026-09');
  assert.equal(history.archivedBy, 'admin@nhs.net');
  assert.equal(history.archivedByRun, null);
  assert.ok(history.evidence.length > 0, 'figures are worked out from September’s data');
  assert.deepEqual(h.archiveLoads, [{ month: 'September 2026', includeHistory: false }]);

  const deleted = await h.scheduler.deleteCachedMonth({ month: 'August 2026' });
  assert.deepEqual(deleted, { month: 'August 2026', deleted: 1 });
  assert.deepEqual(await h.scheduler.deleteCachedMonth({ month: '' }), { month: '', deleted: 1 });
  assert.deepEqual(h.db.list('caip-analyses').map(doc => doc.id), ['A81002_entire_timeframe'], 'October is untouched');

  const after = await h.scheduler.summariseCachedMonths();
  assert.deepEqual(after.months.map(group => [group.month, group.count]), [[MONTH, 1]]);
  assert.deepEqual(after.comparison, { month: 'September 2026', archived: 2 });

  await assert.rejects(() => h.scheduler.archiveCachedMonth({ month: '' }), { code: 'invalid-month' });
  await assert.rejects(() => h.scheduler.deleteCachedMonth({ month: 'Smarch 2026' }), { code: 'invalid-month' });
});

test('the most viewed practices can be prepared in advance without emailing anyone', async () => {
  const recent = new Date(START - 5 * 86_400_000);
  const h = harness({
    initial: seed({
      'practiceUsage/A81002': { odsCode: 'A81002', gpName: 'QUEENS PARK MEDICAL CENTRE', count: 90, lastUsed: recent },
      'practiceUsage/Z99999': { odsCode: 'Z99999', gpName: 'NOT OPENED LATELY', count: 500, lastUsed: new Date(START - 200 * 86_400_000) },
      'practiceUsage/C83001': { odsCode: 'C83001', gpName: 'HILLTOP PRACTICE', count: 40, lastUsed: recent },
      'practiceUsage/D84000': { odsCode: 'D84000', gpName: 'QUIET SURGERY', count: 2, lastUsed: recent },
    }),
  });

  const overview = await h.scheduler.getOverview();
  assert.deepEqual(overview.popularPractices.map(item => item.odsCode), ['A81002', 'C83001', 'D84000']);

  const run = await h.scheduler.startRun({ month: MONTH, popularCount: 2 });
  assert.equal(run.popularRequested, 2);
  assert.equal(run.popularPracticeCount, 1, 'A81002 is already scheduled, so only C83001 is added');
  assert.equal(run.scheduledPracticeCount, 2);
  assert.equal(run.practiceCount, 3);
  const queued = jobs(h, run.runId);
  assert.equal(queued.C83001.reason, 'popular');
  assert.equal(queued.A81002.reason, 'scheduled');

  await h.scheduler.advance();
  ['A81002', 'B82005', 'C83001'].forEach(ods => h.openai.finish(h.openai.idFor(ods)));
  h.tick();
  await h.scheduler.advance();

  assert.equal(h.db.get('caip-analyses/C83001_entire_timeframe').analysis, ANALYSIS_TEXT, 'ready on the dashboard');
  assert.equal(jobs(h, run.runId).C83001.status, 'completed');
  assert.deepEqual(h.sent.filter(message => !message.subject.startsWith('[CAIP.app]')).map(message => message.to).sort(), ['jo@nhs.net', 'pat@nhs.net', 'sam@nhs.net']);
});

test('monthly emails show what changed since last month and carry CAIP.app news', async () => {
  const h = harness({
    initial: seed({
      'caip-analyses/A81002_entire_timeframe': {
        odsCode: 'A81002', practiceName: 'QUEENS PARK MEDICAL CENTRE', month: 'September 2026', analysis: 'old',
        evidence: [{ key: 'dnaPct', value: 9.25, percentile: 99 }, { key: 'sameDayPct', value: 20, percentile: 1 }],
      },
    }),
    loadNews: async () => [
      { headline: 'PCN analyses are here', body: 'Open any PCN to generate one.' },
      { headline: 'Second item', body: '' },
    ],
  });
  await h.scheduler.startRun({ month: MONTH });
  await h.scheduler.advance();
  h.openai.finish(h.openai.idFor('A81002'));
  h.tick();
  await h.scheduler.advance();

  const email = h.sent.find(message => message.to === 'jo@nhs.net');
  assert.match(email.html, /What changed since September 2026/);
  assert.match(email.html, /Did not attend \(DNA\) rate/);
  assert.match(email.html, /9\.25%/);
  assert.match(email.html, /99th &rarr;/);
  assert.match(email.text, /WHAT CHANGED SINCE SEPTEMBER 2026/);
  assert.match(email.html, /CAIP\.app news/);
  assert.match(email.html, /PCN analyses are here/);
  assert.match(email.text, /PCN analyses are here\nOpen any PCN to generate one\./);
});

test('a PCN can be scheduled: its pooled analysis is generated once and emailed', async () => {
  const h = harness({
    initial: {
      'caipScheduleSubscriptions/p1': sub('lead@nhs.net', 'PCN-U00001', { practiceName: 'EXAMPLE PCN' }),
      'caipSchedules/PCN-U00001': { odsCode: 'PCN-U00001', practiceName: 'EXAMPLE PCN', active: true, activeSubscribers: 1 },
    },
  });
  const run = await h.scheduler.startRun({ month: MONTH });
  assert.equal(jobs(h, run.runId)['PCN-U00001'].entityType, 'pcn');

  await h.scheduler.advance();
  const request = h.openai.created[0].body;
  assert.match(request.input, /PCN CONTEXT/);
  assert.match(request.input, /PCN name: Example PCN/);
  assert.match(request.input, /Member practices: 3/);
  assert.match(request.input, /QUEENS PARK MEDICAL CENTRE \(A81002\): list size 18,000/);
  assert.doesNotMatch(request.input, /Practice name:/);

  h.openai.finish(h.openai.idFor('PCN-U00001'));
  h.tick();
  await h.scheduler.advance();
  const saved = h.db.get('caip-analyses/PCN-U00001_entire_timeframe');
  assert.equal(saved.analysis, ANALYSIS_TEXT);
  assert.ok(saved.evidence.length > 0, 'figures are kept for next month’s comparison');
  const email = h.sent.find(message => message.to === 'lead@nhs.net');
  assert.match(email.subject, /CAIP Analysis: Example PCN \(PCN-U00001\)/);
  assert.match(email.html, /Open this PCN in CAIP Analytics/);
  assert.match(email.html, /\?practice=PCN-U00001/);
});

test('the whole run: submit in background mode, save each analysis, email every subscriber once, then finish', async () => {
  const h = harness();
  const run = await h.scheduler.startRun({ month: MONTH, triggeredBy: 'admin@nhs.net' });

  const first = await h.scheduler.advance();
  assert.equal(first.submitted, 2);
  assert.equal(h.openai.created.length, 2);
  const request = h.openai.created.find(item => item.body.metadata.ods_code === 'A81002').body;
  assert.equal(request.background, true);
  assert.deepEqual(request.background_options, { completion_window: '8h' });
  assert.equal(request.service_tier, 'default');
  assert.equal(request.model, 'gpt-6.2-astra');
  assert.match(request.instructions, /expert UK GP primary care demand and capacity analyst/);
  assert.match(request.input, /Practice name: QUEENS PARK MEDICAL CENTRE/);
  assert.match(request.input, /Practice list size: 18,000/);
  assert.equal(jobs(h, run.runId).A81002.status, 'submitted');
  assert.equal(h.sent.length, 0);

  // Nothing finished yet: the tick only polls.
  h.tick();
  const waiting = await h.scheduler.advance();
  assert.equal(waiting.completed, 0);
  assert.equal(h.openai.created.length, 2, 'never resubmitted while OpenAI is still working');

  h.openai.finish(h.openai.idFor('A81002'));
  h.tick();
  const second = await h.scheduler.advance();
  assert.equal(second.completed, 1);
  assert.equal(second.notified, 2);

  const saved = h.db.get('caip-analyses/A81002_entire_timeframe');
  assert.equal(saved.analysis, ANALYSIS_TEXT);
  assert.equal(saved.month, MONTH);
  assert.equal(saved.cacheKey, 'entire_timeframe');
  assert.equal(saved.scope, 'entire_timeframe');
  assert.equal(saved.promptVersion, PROMPT_VERSION);
  assert.equal(saved.source, 'scheduled');
  assert.equal(h.db.get('usageStatsV3/global').totalAnalyses, 11);
  assert.equal(h.db.list('analysisEvents').length, 1);
  assert.equal(h.db.get('caipSchedules/A81002').lastRunMonth, MONTH);

  assert.deepEqual(h.sent.map(message => message.to).sort(), ['jo@nhs.net', 'sam@nhs.net']);
  const email = h.sent[0];
  assert.equal(email.subject, 'Your October 2026 CAIP Analysis: QUEENS PARK MEDICAL CENTRE (A81002)');
  assert.match(email.headers['List-Unsubscribe'], /^<https:\/\/caip\.app\/api\/caip-schedule\?unsubscribe=[a-z0-9]+>$/);
  assert.equal(email.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.match(email.html, /Your monthly analysis/);
  assert.match(email.html, /Stop these monthly emails/);
  assert.equal(jobs(h, run.runId).A81002.status, 'completed');
  assert.equal(h.db.get(`caipScheduleRuns/${run.runId}`).status, 'running');

  h.openai.finish(h.openai.idFor('B82005'));
  h.tick();
  await h.scheduler.advance();
  assert.deepEqual(h.sent.slice(2).map(message => message.to), ['pat@nhs.net', 'jason.gomez@nhs.net']);
  assert.match(h.sent.at(-1).subject, /Monthly CAIP run October 2026: 2\/2 completed/);

  const finished = h.db.get(`caipScheduleRuns/${run.runId}`);
  assert.equal(finished.status, 'completed');
  assert.equal(finished.counts.completed, 2);
  assert.equal(finished.emailsSent, 3);
  assert.equal(finished.usage.outputTokens, 5000);
  assert.equal(h.contextLoads(), 1, 'national data is loaded only when there is something to submit');

  h.tick();
  assert.deepEqual(await h.scheduler.advance(), { idle: true });
  assert.equal(h.sent.length, 4, 'nobody is emailed twice');
});

test('the run refuses data that is not live yet, and a second run for the same month needs confirming', async () => {
  const h = harness({ latest: { id: '2026-09', label: 'September 2026' } });
  await assert.rejects(h.scheduler.startRun({ month: MONTH }), error => error.status === 409 && error.code === 'month-mismatch');
  assert.equal(h.db.list('caip-analyses').length, 3, 'nothing is deleted when the month does not match');

  const live = harness();
  const first = await live.scheduler.startRun({ month: MONTH });
  await live.scheduler.advance();
  await assert.rejects(live.scheduler.startRun({ month: MONTH }), error => error.code === 'run-exists');

  const second = await live.scheduler.startRun({ month: MONTH, force: true });
  assert.notEqual(second.runId, first.runId);
  assert.equal(live.db.get(`caipScheduleRuns/${first.runId}`).status, 'superseded');
  assert.deepEqual(live.openai.cancelled.sort(), ['resp_1', 'resp_2']);
  assert.equal(live.db.get('caipScheduleState/current').runId, second.runId);
});

test('an analysis generated on the dashboard after the refresh is emailed instead of paying for another', async () => {
  const h = harness();
  const run = await h.scheduler.startRun({ month: MONTH });
  h.tick(60_000);
  h.db.store.set('caip-analyses/A81002_entire_timeframe', {
    odsCode: 'A81002',
    practiceName: 'QUEENS PARK MEDICAL CENTRE',
    month: MONTH,
    cacheKey: 'entire_timeframe',
    analysis: ANALYSIS_TEXT,
    generatedAt: new Date(START + 60_000),
    promptVersion: PROMPT_VERSION,
  });

  const result = await h.scheduler.advance();
  assert.equal(result.reused, 1);
  assert.deepEqual(h.openai.created.map(item => item.body.metadata.ods_code), ['B82005']);
  assert.deepEqual(h.sent.map(message => message.to).sort(), ['jo@nhs.net', 'sam@nhs.net']);
  assert.equal(jobs(h, run.runId).A81002.reused, true);
});

test('an analysis a practice generated before the run is sent rather than paid for again; Run again regenerates it', async () => {
  const generated = {
    odsCode: 'A81002',
    practiceName: 'QUEENS PARK MEDICAL CENTRE',
    month: MONTH,
    cacheKey: 'entire_timeframe',
    analysis: ANALYSIS_TEXT,
    generatedAt: new Date(START - 86_400_000),
    promptVersion: PROMPT_VERSION,
  };
  const h = harness({ initial: seed({ 'caip-analyses/A81002_entire_timeframe': generated }) });
  const run = await h.scheduler.startRun({ month: MONTH });
  const result = await h.scheduler.advance();
  assert.equal(result.reused, 1);
  assert.deepEqual(h.openai.created.map(item => item.body.metadata.ods_code), ['B82005']);
  assert.ok(jobs(h, run.runId).A81002.evidence.length > 0, 'the email carries this month’s figures');
  assert.deepEqual(h.sent.map(message => message.to).sort(), ['jo@nhs.net', 'sam@nhs.net']);

  h.tick();
  const again = await h.scheduler.startRun({ month: MONTH, force: true });
  await h.scheduler.advance();
  assert.equal(h.db.get(`caipScheduleRuns/${again.runId}`).force, true);
  assert.deepEqual(h.openai.created.slice(1).map(item => item.body.metadata.ods_code).sort(), ['A81002', 'B82005']);
});

test('subscribing after generating this month’s analysis emails it now, and the run does not send it again', async () => {
  const h = harness({
    initial: seed({
      'caip-analyses/A81002_entire_timeframe': {
        odsCode: 'A81002', practiceName: 'QUEENS PARK MEDICAL CENTRE', month: MONTH, analysis: ANALYSIS_TEXT,
        generatedAt: new Date(START - 3_600_000), promptVersion: PROMPT_VERSION,
      },
    }),
  });

  assert.equal(await h.scheduler.onSubscriptionConfirmed({ odsCode: 'A81002', subscriptionId: 's1' }), 'sent-now');
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].to, 'jo@nhs.net');
  assert.match(h.sent[0].html, /QUEENS PARK MEDICAL CENTRE/);
  assert.equal(h.db.get('caipScheduleSubscriptions/s1').lastEmailedMonth, MONTH);
  assert.equal(await h.scheduler.onSubscriptionConfirmed({ odsCode: 'B82005', subscriptionId: 's3' }), 'next-release', 'B82005 only has September’s');

  await h.scheduler.startRun({ month: MONTH });
  await h.scheduler.advance();
  assert.deepEqual(h.sent.map(message => message.to), ['jo@nhs.net', 'sam@nhs.net'], 'sam gets it from the run; jo is not sent it twice');
});

test('a subscriber does not join last month’s run once newer data is live', async () => {
  const latest = { id: '2026-10', label: MONTH };
  const h = harness({ latest });
  const run = await h.scheduler.startRun({ month: MONTH });
  h.db.store.set('caipSchedules/C83001', { odsCode: 'C83001', practiceName: 'HILLTOP PRACTICE', active: true, activeSubscribers: 1 });
  latest.id = '2026-11';
  latest.label = 'November 2026';

  assert.equal(await h.scheduler.onSubscriptionConfirmed({ odsCode: 'C83001', subscriptionId: 's10' }), 'next-release');
  assert.equal(jobs(h, run.runId).C83001, undefined);
});

test('a failed generation is retried once, then reported to the administrator', async () => {
  const h = harness();
  const run = await h.scheduler.startRun({ month: MONTH });
  await h.scheduler.advance();
  h.openai.finish(h.openai.idFor('B82005'));
  h.openai.finish(h.openai.idFor('A81002'), 'failed', { error: { message: 'server_error' } });
  h.tick();
  await h.scheduler.advance();
  assert.equal(jobs(h, run.runId).A81002.status, 'queued', 'queued again for the next tick');
  assert.equal(jobs(h, run.runId).A81002.generationAttempts, 1);
  h.tick();
  await h.scheduler.advance();
  assert.equal(jobs(h, run.runId).A81002.status, 'submitted');
  assert.equal(h.openai.created.filter(item => item.body.metadata.ods_code === 'A81002').length, 2);

  h.openai.finish(h.openai.idFor('A81002'), 'incomplete', { incomplete_details: { reason: 'max_output_tokens' } });
  h.tick();
  await h.scheduler.advance();
  const failed = jobs(h, run.runId).A81002;
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /max_output_tokens/);
  const finished = h.db.get(`caipScheduleRuns/${run.runId}`);
  assert.equal(finished.status, 'completed');
  assert.equal(finished.counts.failed, 1);
  const summary = h.sent.find(message => message.to === 'jason.gomez@nhs.net');
  assert.match(summary.subject, /1\/2 completed, 1 need attention/);
  assert.match(summary.html, /QUEENS PARK MEDICAL CENTRE \(A81002\): Failed/);
});

test('when OpenAI rejects the discounted window the job still runs and the fallback is recorded', async () => {
  const h = harness({ openai: fakeOpenAI({ rejectWindow: true }), env: { OPENAI_MODEL: 'gpt-5.4' } });
  const run = await h.scheduler.startRun({ month: MONTH });
  await h.scheduler.advance();
  const job = jobs(h, run.runId).A81002;
  assert.equal(job.status, 'submitted');
  assert.equal(job.windowFallback, true);
  assert.equal(job.completionWindow, 'soonest');
});

test('a new subscriber gets the finished analysis now, or their practice joins the current run', async () => {
  const h = harness({
    initial: seed({
      'caipSchedules/D84001': { odsCode: 'D84001', practiceName: 'NEW PRACTICE', active: true, activeSubscribers: 1 },
    }),
  });
  assert.equal(await h.scheduler.onSubscriptionConfirmed({ odsCode: 'A81002', subscriptionId: 's1' }), 'next-release', 'no run yet');

  const run = await h.scheduler.startRun({ month: MONTH });
  // D84001's schedule existed at the start, so it is part of the run already.
  assert.equal(await h.scheduler.onSubscriptionConfirmed({ odsCode: 'D84001', subscriptionId: 'x' }), 'in-progress');

  await h.scheduler.advance();
  h.openai.finish(h.openai.idFor('A81002'));
  h.tick();
  await h.scheduler.advance();
  const before = h.sent.length;

  h.db.store.set('caipScheduleSubscriptions/s9', sub('kim@nhs.net', 'A81002'));
  assert.equal(await h.scheduler.onSubscriptionConfirmed({ odsCode: 'A81002', subscriptionId: 's9' }), 'sent-now');
  assert.equal(h.sent.length, before + 1);
  assert.equal(h.sent.at(-1).to, 'kim@nhs.net');
  assert.ok(jobs(h, run.runId).A81002.notifiedSubscriptionIds.includes('s9'));

  // A practice that was not scheduled when the run started joins it.
  h.db.store.set('caipSchedules/C83001', { odsCode: 'C83001', practiceName: 'HILLTOP PRACTICE', active: true, activeSubscribers: 1 });
  assert.equal(await h.scheduler.onSubscriptionConfirmed({ odsCode: 'C83001', subscriptionId: 's10' }), 'in-progress');
  assert.equal(jobs(h, run.runId).C83001.status, 'queued');
  assert.equal(h.db.get(`caipScheduleRuns/${run.runId}`).status, 'running');
});

test('cancelling a run cancels the OpenAI responses still in progress', async () => {
  const h = harness();
  const run = await h.scheduler.startRun({ month: MONTH });
  await h.scheduler.advance();
  const result = await h.scheduler.cancelRun(run.runId, { by: 'admin@nhs.net' });
  assert.equal(result.cancelledJobs, 2);
  assert.deepEqual(h.openai.cancelled.sort(), ['resp_1', 'resp_2']);
  assert.equal(h.db.get(`caipScheduleRuns/${run.runId}`).status, 'cancelled');
  assert.ok(Object.values(jobs(h, run.runId)).every(job => job.status === 'cancelled'));
  assert.equal(await h.scheduler.onSubscriptionConfirmed({ odsCode: 'A81002', subscriptionId: 's1' }), 'next-release');
});

test('overlapping ticks do not process the same jobs', async () => {
  const h = harness();
  await h.scheduler.startRun({ month: MONTH });
  await acquireLock(h.db, 'scheduler', { holder: 'other-tick', leaseMs: 60_000, now: START });
  assert.deepEqual(await h.scheduler.advance(), { locked: true });
  assert.equal(h.openai.created.length, 0);
});

test('practice status shows progress without personal details; the overview lists subscribers for admins', async () => {
  const h = harness();
  await h.scheduler.startRun({ month: MONTH });
  await h.scheduler.advance();

  const status = await h.scheduler.getPracticeStatus('A81002');
  assert.deepEqual(status, {
    odsCode: 'A81002',
    scheduled: true,
    lastAnalysisMonth: null,
    currentRun: { month: MONTH, status: 'preparing' },
  });
  assert.doesNotMatch(JSON.stringify(status), /@/);
  assert.deepEqual((await h.scheduler.getPracticeStatus('C83001')).currentRun, { month: MONTH, status: 'not-included' });

  const overview = await h.scheduler.getOverview();
  assert.equal(overview.config.scheduled.model, 'gpt-6.2-astra');
  assert.equal(overview.config.apiKeyConfigured, true);
  assert.doesNotMatch(JSON.stringify(overview), /sk-test/);
  assert.deepEqual(overview.totals, { practices: 2, subscribers: 3 });
  assert.deepEqual(overview.schedules.find(item => item.odsCode === 'A81002').subscribers.map(item => item.email).sort(), ['jo@nhs.net', 'sam@nhs.net']);
  assert.equal(overview.currentRun.jobs.length, 2);
  assert.equal('evidence' in overview.currentRun.jobs[0], false);
  assert.equal(typeof overview.currentRun.createdAt, 'number');
  assert.equal(overview.latestRunForMonth.status, 'running');
  assert.equal(overview.analysesCount, 0);
});

import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import { analysesFor, scheduleStatus } from '../api/_lib/caipAnalysisIndex.js';
import { archivedAnalysis, listAnalyses, saveAnalysis, savedAnalysis } from '../api/_lib/caipAnalyses.js';
import { jobsInFull, runsInFull } from '../api/_lib/caipRunStore.js';
import { createCaipScheduler, isRunInProgress } from '../api/_lib/caipScheduler.js';
import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';
import {
  ANALYSIS_TEXT, LAST_MONTH, MONTH, clearAnalyses, fakeOpenAI, loadContext, publishBothMonths, statementsDuring, subscribe,
} from './helpers/analyses.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const ADMINISTRATOR = 'jason.gomez@nhs.net';
const FIGURES = [{ key: 'dnaPct', value: 9.25, percentile: 99 }, { key: 'sameDayPct', value: 20, percentile: 1 }];

let db;
let jo;
let sam;
let pat;
before(async () => {
  db = await createTestDatabase();
  await publishBothMonths(db);
});
// Two people follow A00001 and one follows B00002. Nobody follows C00003.
beforeEach(async () => {
  await clearAnalyses(db);
  jo = await subscribe(db, 'jo@nhs.net', 'A00001');
  sam = await subscribe(db, 'sam@nhs.net', 'A00001');
  pat = await subscribe(db, 'pat@nhs.net', 'B00002');
  await subscribe(db, 'left@nhs.net', 'B00002', { status: 'cancelled' });
  await subscribe(db, 'unconfirmed@nhs.net', 'C00003', { status: 'pending' });
});

const save = (odsCode, month, details = {}) => saveAnalysis(db, {
  odsCode, practiceName: `${odsCode} SURGERY`, month, analysis: 'an older one', evidence: FIGURES,
  promptVersion: PROMPT_VERSION, model: null, source: 'dashboard', ...details,
});

/** A scheduler with everything outside the database replaced, and what it did. */
function start({ openai = fakeOpenAI(), latest = { id: '2026-10', label: MONTH }, popularPractices = async () => [], env = {}, send } = {}) {
  const sent = [];
  const loads = [];
  const recorded = [];
  const scheduler = createCaipScheduler({
    env: { OPENAI_KEY: 'sk-test', OPENAI_MODEL: 'gpt-6.2-astra', OPENAI_REASONING_EFFORT: 'high', ...env },
    fetchImpl: openai.fetchImpl,
    send: async (message) => { await send?.(message); sent.push(message); },
    appUrl: 'https://caip.app',
    loadContext: (options) => { loads.push(options.month); return loadContext(options); },
    loadLatestMonth: async () => latest,
    usage: { popularPractices, recordAnalysis: async (_, details) => { recorded.push(details); } },
    emailGapMs: 0,
  });
  return { ...scheduler, openai, sent, loads, recorded, latest };
}

const theRun = async () => (await runsInFull(db))[0];
const jobs = async (id) => Object.fromEntries((await jobsInFull(db, id ?? (await theRun()).id)).map((job) => [job.odsCode, job]));
const statuses = async () => Object.fromEntries(Object.entries(await jobs()).map(([code, job]) => [code, job.status]));
const addresses = (messages) => messages.map((message) => message.to).sort();
const toSubscribers = ({ sent }) => sent.filter((message) => message.to !== ADMINISTRATOR);

test('confirming a month archives the old analyses and queues one job for each practice people follow', async () => {
  await save('A00001', LAST_MONTH, { analysis: 'september' });
  await save('C00003', LAST_MONTH, { evidence: [] });
  await save('B00002', MONTH);
  await db.query("INSERT INTO app.analyses (ods_code, practice_name, analysis, source) VALUES ('D00005', 'No month', 'text', 'dashboard')");
  const h = start();
  const run = await h.startRun({ month: MONTH });

  assert.deepEqual(
    [run.month, run.status, run.practiceCount, run.popularCount, run.archivedAnalyses, run.model, run.reasoningEffort, run.completionWindow],
    [MONTH, 'running', 2, 0, 2, 'gpt-6.2-astra', 'high', '8h'],
  );
  assert.deepEqual(await statuses(), { A00001: 'queued', B00002: 'queued' });
  assert.deepEqual((await listAnalyses(db)).map((item) => item.odsCode), ['B00002'], 'one already written from this month’s data stays');

  const kept = await archivedAnalysis(db, 'A00001', LAST_MONTH);
  assert.deepEqual([kept.analysis, kept.evidence], ['september', FIGURES]);
  assert.ok((await archivedAnalysis(db, 'C00003', LAST_MONTH)).evidence.length > 2, 'missing figures are worked out first');
  assert.deepEqual(h.loads, [LAST_MONTH]);
  assert.deepEqual((await analysesFor('A00001', MONTH)).previous.analysis, 'september', 'pages offer last month’s at once');
  assert.equal(await isRunInProgress(), true);
});

test('the whole run: write in the background, save, email each subscriber once, then finish', async () => {
  const h = start();
  await h.startRun({ month: MONTH });
  const first = await h.advance();
  assert.deepEqual([first.submitted, first.completed, first.emailed, first.idle], [2, 0, 0, false]);
  const request = h.openai.created.find(({ body }) => body.metadata.ods_code === 'A00001').body;
  assert.equal(request.background, true);
  assert.deepEqual(request.background_options, { completion_window: '8h' });
  assert.deepEqual([request.service_tier, request.model, request.reasoning], ['default', 'gpt-6.2-astra', { effort: 'high' }]);
  assert.match(request.instructions, /expert UK GP primary care demand and capacity analyst/);
  assert.match(request.input, /Practice name: A00001 SURGERY/);
  assert.match(request.input, /Practice list size: 7,001/);
  assert.deepEqual(await statuses(), { A00001: 'submitted', B00002: 'submitted' });

  assert.equal((await h.advance()).completed, 0);
  assert.equal(h.openai.created.length, 2, 'never asked for again while OpenAI is working');

  h.openai.finish('A00001');
  const second = await h.advance();
  assert.deepEqual([second.completed, second.emailed], [1, 2]);
  const saved = await savedAnalysis(db, 'A00001');
  assert.deepEqual(
    [saved.analysis, saved.month, saved.promptVersion, saved.source, saved.model, saved.practiceName],
    [ANALYSIS_TEXT, MONTH, PROMPT_VERSION, 'scheduled', 'gpt-6.2-astra', 'A00001 SURGERY'],
  );
  assert.ok(saved.evidence.length > 10);
  assert.equal((await analysesFor('A00001', MONTH)).saved.analysis, ANALYSIS_TEXT, 'the page shows it');
  assert.deepEqual(h.recorded, [{
    odsCode: 'A00001', practiceName: 'A00001 SURGERY', pcnName: 'EXAMPLE PCN', icbName: 'Example ICB', month: MONTH,
    scope: 'entire_timeframe', promptVersion: PROMPT_VERSION, source: 'scheduled',
  }], 'it is counted once');

  assert.deepEqual(addresses(h.sent), ['jo@nhs.net', 'sam@nhs.net']);
  const [email] = h.sent;
  assert.equal(email.subject, 'Your October 2026 CAIP Analysis: A00001 SURGERY (A00001)');
  assert.match(email.headers['List-Unsubscribe'], /^<https:\/\/caip\.app\/api\/caip-schedule\?unsubscribe=[a-f0-9]{48}>$/);
  assert.equal(email.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.match(email.html, /Your monthly analysis/);
  assert.match(email.html, /Stop these monthly emails/);
  assert.deepEqual([await statuses(), (await theRun()).status], [{ A00001: 'completed', B00002: 'submitted' }, 'running']);

  h.openai.finish('B00002');
  await h.advance();
  assert.deepEqual(h.sent.slice(2).map((message) => message.to), ['pat@nhs.net', ADMINISTRATOR]);
  assert.match(h.sent.at(-1).subject, /Monthly CAIP run October 2026: 2\/2 completed/);
  assert.match(h.sent.at(-1).html, /8,000 \/ 5,000/);

  const run = await theRun();
  assert.equal(run.status, 'completed');
  assert.deepEqual(
    [run.counts, run.emailsSent, run.emailsFailed, run.inputTokens, run.outputTokens],
    [{ completed: 2 }, 3, 0, 8000, 5000],
  );
  assert.deepEqual(h.loads, [MONTH], 'the national data is loaded only when there is something to send');

  assert.equal((await h.advance()).idle, true);
  assert.equal(h.sent.length, 4, 'nobody is emailed twice');
});

test('the timer does not wake the database when no run is going', async () => {
  assert.equal(await isRunInProgress(), false);
  assert.equal(await statementsDuring(db, isRunInProgress), 0);

  const h = start();
  await h.startRun({ month: MONTH });
  assert.equal(await statementsDuring(db, async () => assert.equal(await isRunInProgress(), true)), 0);
  await h.advance();
  h.openai.finish('A00001');
  h.openai.finish('B00002');
  await h.advance();
  assert.equal(await statementsDuring(db, async () => assert.equal(await isRunInProgress(), false)), 0);
});

test('a run refuses data that is not live yet, and a month is only run again on purpose', async () => {
  await save('A00001', LAST_MONTH);
  const early = start({ latest: { id: '2026-09', label: LAST_MONTH } });
  await assert.rejects(early.startRun({ month: MONTH }), { status: 409, message: /newest data is September 2026, not October 2026/ });
  assert.equal((await listAnalyses(db)).length, 1, 'nothing is archived when the month does not match');
  await assert.rejects(start({ env: { OPENAI_KEY: '' } }).startRun({ month: MONTH }), { status: 503 });

  const h = start();
  const first = await h.startRun({ month: MONTH });
  await h.advance();
  await assert.rejects(h.startRun({ month: MONTH }), { status: 409, message: /already been started \(running\)/ });

  const second = await h.startRun({ month: MONTH, force: true });
  assert.notEqual(second.id, first.id);
  assert.equal((await runsInFull(db, { id: first.id }))[0].status, 'superseded');
  assert.deepEqual(h.openai.cancelled.sort(), ['resp_1', 'resp_2']);
});

test('two administrators who start a run at the same moment start one', async () => {
  const h = start();
  const results = await Promise.allSettled([h.startRun({ month: MONTH }), h.startRun({ month: MONTH })]);
  assert.deepEqual(results.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(results.find((result) => result.status === 'rejected').reason.status, 409);
  assert.equal((await runsInFull(db, { limit: 5 })).length, 1);
});

test('the most-viewed practices are prepared without emailing anyone', async () => {
  const asked = [];
  const popularPractices = async (_, options) => {
    asked.push(options);
    return [
      { odsCode: 'A00001', practiceName: 'A00001 SURGERY', views: 90 },
      { odsCode: 'C00003', practiceName: 'C00003 SURGERY', views: 40 },
      { odsCode: 'not a code', practiceName: 'Odd', views: 5 },
    ];
  };
  const h = start({ popularPractices });
  const run = await h.startRun({ month: MONTH, popularCount: 2 });
  assert.equal(asked[0].limit, 2);
  assert.equal(Math.round((Date.now() - asked[0].since) / 86_400_000), 60);
  assert.deepEqual([run.popularRequested, run.popularCount, run.practiceCount], [2, 1, 3], 'A00001 is followed already');
  assert.equal((await jobs()).C00003.reason, 'popular');

  await h.advance();
  assert.equal(h.openai.asked().at(-1), 'C00003', 'practices people are waiting for go first');
  ['A00001', 'B00002', 'C00003'].forEach((code) => h.openai.finish(code));
  await h.advance();
  assert.equal((await savedAnalysis(db, 'C00003')).analysis, ANALYSIS_TEXT);
  assert.equal((await theRun()).status, 'completed');
  assert.deepEqual(addresses(toSubscribers(h)), ['jo@nhs.net', 'pat@nhs.net', 'sam@nhs.net']);
});

test('the emails show what has changed since last month', async () => {
  await save('A00001', LAST_MONTH);
  const h = start();
  await h.startRun({ month: MONTH });
  await h.advance();
  h.openai.finish('A00001');
  await h.advance();
  const email = h.sent.find((message) => message.to === 'jo@nhs.net');
  assert.match(email.html, /What changed since September 2026/);
  assert.match(email.html, /Did not attend \(DNA\) rate/);
  assert.match(email.html, /9\.25%/);
  assert.match(email.html, /99th &rarr;/);
  assert.match(email.text, /WHAT CHANGED SINCE SEPTEMBER 2026/);
});

test('a PCN’s analysis is written once from all its practices and emailed', async () => {
  await clearAnalyses(db);
  await subscribe(db, 'lead@nhs.net', 'PCN-U00001', { practiceName: 'EXAMPLE PCN' });
  const h = start();
  await h.startRun({ month: MONTH });
  await h.advance();
  const { input } = h.openai.created[0].body;
  assert.match(input, /PCN CONTEXT/);
  assert.match(input, /Member practices: 2/);
  assert.match(input, /A00001 SURGERY \(A00001\): list size 7,001/);
  assert.doesNotMatch(input, /Practice name:/);

  h.openai.finish('PCN-U00001');
  await h.advance();
  const saved = await savedAnalysis(db, 'PCN-U00001');
  assert.equal(saved.analysis, ANALYSIS_TEXT);
  assert.ok(saved.evidence.length > 0, 'the figures are kept for next month’s comparison');
  const email = h.sent.find((message) => message.to === 'lead@nhs.net');
  assert.match(email.subject, /CAIP Analysis: EXAMPLE PCN \(PCN-U00001\)/i);
  assert.match(email.html, /Open this PCN in CAIP Analytics/);
  assert.match(email.html, /\?practice=PCN-U00001/);
});

test('an analysis the practice already generated this month is sent rather than paid for again', async () => {
  await save('A00001', MONTH, { analysis: ANALYSIS_TEXT, evidence: [] });
  await save('B00002', MONTH, { promptVersion: '1.0' });
  const h = start();
  await h.startRun({ month: MONTH });
  const progress = await h.advance();
  assert.deepEqual([progress.reused, progress.submitted, progress.emailed], [1, 1, 2]);
  assert.deepEqual(h.openai.asked(), ['B00002'], 'one from an older prompt is written again');
  assert.equal((await jobs()).A00001.reused, true);
  assert.equal(h.recorded.length, 0, 'it was counted when it was written');
  assert.deepEqual(addresses(h.sent), ['jo@nhs.net', 'sam@nhs.net']);
  assert.ok((await savedAnalysis(db, 'A00001')).evidence.length > 0, 'the email carries this month’s figures');

  const again = await h.startRun({ month: MONTH, force: true });
  await h.advance();
  assert.equal(again.forced, true);
  assert.deepEqual(h.openai.asked().slice(1).sort(), ['A00001', 'B00002'], 'Run again writes every one afresh');
  h.openai.finish('A00001');
  await h.advance();
  assert.deepEqual(addresses(h.sent), ['jo@nhs.net', 'jo@nhs.net', 'sam@nhs.net', 'sam@nhs.net'], 'and sends it again');
});

test('a run that replaces a cancelled one does not email anyone the same month twice', async () => {
  const h = start();
  const first = await h.startRun({ month: MONTH });
  await h.advance();
  h.openai.finish('A00001');
  await h.advance();
  assert.deepEqual(addresses(h.sent), ['jo@nhs.net', 'sam@nhs.net']);
  assert.deepEqual(await h.cancelRun(first.id, { by: null }), { month: MONTH, cancelledJobs: 1 });

  await h.startRun({ month: MONTH });
  await h.advance();
  h.openai.finish('B00002');
  await h.advance();
  assert.equal((await theRun()).status, 'completed');
  assert.deepEqual(addresses(toSubscribers(h)), ['jo@nhs.net', 'pat@nhs.net', 'sam@nhs.net']);
});

test('a practice that is no longer in the data is skipped, with the reason', async () => {
  await subscribe(db, 'closed@nhs.net', 'Z99999');
  await subscribe(db, 'gone@nhs.net', 'PCN-U99999');
  const h = start();
  await h.startRun({ month: MONTH });
  assert.equal((await h.advance()).skipped, 2);
  const { Z99999, 'PCN-U99999': pcn } = await jobs();
  assert.match(Z99999.error, /^Z99999 is not in the October 2026 appointment data/);
  assert.match(pcn.error, /has no member practices in the October 2026/);
});

test('a generation that fails is tried once more, then reported to the administrator', async () => {
  const h = start();
  await h.startRun({ month: MONTH });
  await h.advance();
  h.openai.finish('B00002');
  h.openai.finish('A00001', { status: 'failed', error: { message: 'server_error' } });
  await h.advance();
  assert.equal((await jobs()).A00001.status, 'queued');
  await h.advance();
  assert.equal((await jobs()).A00001.status, 'submitted');
  assert.deepEqual(h.openai.asked().filter((code) => code === 'A00001').length, 2);

  h.openai.finish('A00001', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } });
  await h.advance();
  const job = (await jobs()).A00001;
  assert.equal(job.status, 'failed');
  assert.match(job.error, /max_output_tokens/);
  assert.deepEqual([(await theRun()).status, (await theRun()).counts], ['completed', { completed: 1, failed: 1 }]);
  const summary = h.sent.at(-1);
  assert.equal(summary.to, ADMINISTRATOR);
  assert.match(summary.subject, /1\/2 completed, 1 need attention/);
  assert.match(summary.html, /A00001 SURGERY \(A00001\): Failed/);
  assert.equal(await savedAnalysis(db, 'A00001'), undefined);

  await h.retryJob((await theRun()).id, 'A00001');
  assert.equal(await isRunInProgress(), true, 'Try again sets the run going');
  await h.advance();
  h.openai.finish('A00001');
  await h.advance();
  assert.deepEqual([(await theRun()).status, (await theRun()).counts], ['completed', { completed: 2 }]);
  assert.deepEqual(addresses(toSubscribers(h)), ['jo@nhs.net', 'pat@nhs.net', 'sam@nhs.net']);
  assert.equal(h.sent.filter((message) => message.to === ADMINISTRATOR).length, 1, 'the summary is sent once');
  await assert.rejects(h.retryJob((await theRun()).id, 'Z99999'), { status: 404 });
});

test('when OpenAI refuses the cheaper window the analysis is written at full price, and that is recorded', async () => {
  const h = start({ openai: fakeOpenAI({ rejectWindow: true }) });
  await h.startRun({ month: MONTH });
  await h.advance();
  const job = (await jobs()).A00001;
  assert.deepEqual([job.status, job.windowError], ['submitted', 'completion_window unsupported']);
  assert.equal(h.openai.created[0].body.background_options, undefined);
});

test('an OpenAI problem that affects everyone keeps every practice’s place in the queue', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = start();
  await h.startRun({ month: MONTH });
  for (const [status, message] of [[429, 'Slow down'], [401, 'Incorrect API key'], [429, 'You exceeded your current quota']]) {
    h.openai.breakWith(() => ({ status, body: { error: { message } } }));
    await h.advance();
    assert.deepEqual(await statuses(), { A00001: 'queued', B00002: 'queued' });
    assert.equal((await theRun()).lastError, message);
  }
  h.openai.breakWith(null);
  assert.equal((await h.advance()).submitted, 2);
  assert.equal((await theRun()).lastError, null);
});

test('a request OpenAI cannot handle is tried three times, and one it refuses is not', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = start();
  await h.startRun({ month: MONTH });
  h.openai.breakWith((path, { body }) => (JSON.parse(body).metadata.ods_code === 'A00001'
    ? { status: 500, body: { error: { message: 'The server had an error' } } }
    : { status: 400, body: { error: { message: 'Invalid prompt' } } }));
  await h.advance();
  assert.deepEqual(await statuses(), { A00001: 'queued', B00002: 'failed' });
  await h.advance();
  await h.advance();
  assert.deepEqual(await statuses(), { A00001: 'failed', B00002: 'failed' });
  assert.equal((await theRun()).status, 'completed');
});

test('if the connection breaks after sending, the analysis is not asked for again by itself', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = start();
  await h.startRun({ month: MONTH });
  h.openai.breakWith(() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } }); });
  await h.advance();
  h.openai.breakWith(null);
  await h.advance();
  const { A00001 } = await jobs();
  assert.equal(A00001.status, 'failed', 'it may have arrived, and must not be paid for twice');
  assert.match(A00001.error, /connection to OpenAI failed: UND_ERR_SOCKET/);
  assert.equal(h.openai.created.length, 0);
});

test('if the connection was never made, the queue waits for the next check', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = start();
  await h.startRun({ month: MONTH });
  h.openai.breakWith(() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); });
  await h.advance();
  assert.deepEqual(await statuses(), { A00001: 'queued', B00002: 'queued' });
  h.openai.breakWith(null);
  assert.equal((await h.advance()).submitted, 2);
});

test('an analysis that is fetched while OpenAI is down is fetched by the next check', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = start();
  await h.startRun({ month: MONTH });
  await h.advance();
  h.openai.finish('A00001');
  h.openai.breakWith(() => ({ status: 503, body: {} }));
  await h.advance();
  assert.equal((await jobs()).A00001.status, 'submitted');
  h.openai.breakWith(null);
  assert.equal((await h.advance()).completed, 1);
});

test('after 30 hours an analysis is given up on, unless it finished in the meantime', async () => {
  const h = start();
  await h.startRun({ month: MONTH });
  await h.advance();
  await db.query("UPDATE app.analysis_jobs SET submitted_at = now() - interval '31 hours' WHERE ods_code = 'A00001'");
  await h.advance();
  assert.deepEqual(h.openai.cancelled, ['resp_1']);
  const job = (await jobs()).A00001;
  assert.equal(job.status, 'queued', 'it is given one more try');
  assert.equal(job.error, 'OpenAI did not finish within 30 hours.');
});

test('two checks at once write and send everything once', async () => {
  const h = start();
  await h.startRun({ month: MONTH });
  await Promise.all([h.advance(), h.advance(), h.advance()]);
  assert.deepEqual(h.openai.asked().sort(), ['A00001', 'B00002']);
  h.openai.finish('A00001');
  h.openai.finish('B00002');
  const progress = await Promise.all([h.advance(), h.advance(), h.advance()]);
  assert.equal(progress.reduce((sum, item) => sum + item.completed, 0), 2);
  assert.deepEqual(addresses(h.sent), [ADMINISTRATOR, 'jo@nhs.net', 'pat@nhs.net', 'sam@nhs.net']);
  assert.equal((await theRun()).status, 'completed');
});

test('a check that is cut off loses nothing and repeats nothing', async () => {
  const h = start();
  await h.startRun({ month: MONTH });
  // Cut off with one request on its way to OpenAI.
  await db.query("UPDATE app.analysis_jobs SET status = 'submitting' WHERE ods_code = 'A00001'");
  await h.advance();
  assert.deepEqual(await statuses(), { A00001: 'submitting', B00002: 'submitted' }, 'another check may still have it in hand');
  await db.query("UPDATE app.analysis_jobs SET updated_at = now() - interval '11 minutes' WHERE ods_code = 'A00001'");
  assert.equal((await h.advance()).failed, 1);
  assert.match((await jobs()).A00001.error, /may or may not have arrived/);
  assert.deepEqual(h.openai.asked(), ['B00002']);

  // Cut off with one email on its way.
  await h.retryJob((await theRun()).id, 'A00001');
  await h.advance();
  await db.query("INSERT INTO app.analysis_emails (subscription_id, edition, run_id) VALUES ($1, '2026-10', $2)", [jo, (await theRun()).id]);
  h.openai.finish('A00001');
  await h.advance();
  assert.deepEqual(addresses(h.sent), ['sam@nhs.net']);
  assert.equal((await jobs()).A00001.status, 'notifying', 'jo’s may still be going');
  await db.query("UPDATE app.analysis_emails SET updated_at = now() - interval '11 minutes' WHERE subscription_id = $1", [jo]);
  await h.advance();
  assert.deepEqual(addresses(h.sent), ['sam@nhs.net'], 'it may have arrived, so it is not sent again');
  const job = (await jobs()).A00001;
  assert.deepEqual([job.status, job.emailsSent, job.emailsFailed], ['completed', 1, 1]);
});

test('an email the provider refuses for now is sent later, and one it refuses outright is reported', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fast = async (work) => {
    const done = work();
    let finished = false;
    done.finally(() => { finished = true; });
    while (!finished) { await new Promise(setImmediate); t.mock.timers.tick(5000); }
    return done;
  };
  let refusal = { status: 503, retryable: true };
  const h = start({ send: async ({ to }) => { if (to === 'jo@nhs.net') throw Object.assign(new Error('jo@nhs.net refused'), refusal); } });
  await h.startRun({ month: MONTH });
  await fast(h.advance);
  h.openai.finish('A00001');
  await fast(h.advance);
  assert.deepEqual(addresses(h.sent), ['sam@nhs.net']);
  assert.equal((await jobs()).A00001.status, 'notifying', 'jo is tried again at the next check');

  refusal = { status: 422, retryable: false };
  await fast(h.advance);
  const job = (await jobs()).A00001;
  assert.deepEqual([job.status, job.emailsSent, job.emailsFailed], ['completed', 1, 1]);
  assert.ok(console.error.mock.calls.every(({ arguments: words }) => !words.join(' ').includes('jo@nhs.net')), 'no address is logged');
});

test('an email that got no answer may have arrived, so it is not sent again', async (t) => {
  t.mock.method(console, 'error', () => {});
  let sends = 0;
  const h = start({ send: async ({ to }) => { if (to === 'jo@nhs.net') { sends += 1; throw new TypeError('fetch failed'); } } });
  await h.startRun({ month: MONTH });
  await h.advance();
  h.openai.finish('A00001');
  await h.advance();
  await h.advance();
  assert.equal(sends, 1);
  assert.deepEqual([(await jobs()).A00001.status, (await jobs()).A00001.emailsFailed], ['completed', 1]);
});

test('a job whose analysis was deleted before it could be emailed fails', async () => {
  const h = start({ send: () => { throw Object.assign(new Error('later'), { status: 503 }); } });
  await h.startRun({ month: MONTH });
  await h.advance();
  await db.query("UPDATE app.analysis_jobs SET status = 'notifying' WHERE ods_code = 'B00002'");
  await h.advance();
  assert.match((await jobs()).B00002.error, /removed before it could be emailed/);
});

test('someone who leaves while the run is going is not emailed', async () => {
  const h = start();
  await h.startRun({ month: MONTH });
  await h.advance();
  await db.query("UPDATE app.analysis_subscriptions SET status = 'cancelled' WHERE id = ANY($1::uuid[])", [[jo, pat]]);
  h.openai.finish('A00001');
  h.openai.finish('B00002');
  await h.advance();
  assert.deepEqual(addresses(toSubscribers(h)), ['sam@nhs.net']);
  assert.equal((await theRun()).status, 'completed');
});

test('cancelling a run stops OpenAI, and nothing more is saved or sent', async () => {
  const h = start();
  const run = await h.startRun({ month: MONTH });
  await h.advance();
  assert.deepEqual(await h.cancelRun(run.id, { by: null }), { month: MONTH, cancelledJobs: 2 });
  assert.deepEqual(h.openai.cancelled.sort(), ['resp_1', 'resp_2']);
  assert.equal((await theRun()).status, 'cancelled');
  assert.deepEqual(await statuses(), { A00001: 'cancelled', B00002: 'cancelled' });
  assert.equal(await isRunInProgress(), false);
  assert.equal(await h.welcomeSubscriber({ odsCode: 'A00001', subscriptionId: jo }), 'next-release');
  await assert.rejects(h.cancelRun(run.id, { by: null }), { status: 404 });
});

test('a run cancelled while a request is on its way to OpenAI stops that one too', async () => {
  const h = start();
  const run = await h.startRun({ month: MONTH });
  let cancelled = false;
  h.openai.breakWith(async (path) => {
    if (path === '/v1/responses' && !cancelled) { cancelled = true; await h.cancelRun(run.id, { by: null }); }
  });
  await h.advance();
  assert.deepEqual(h.openai.cancelled.sort(), h.openai.created.map(({ id }) => id).sort());
  assert.ok(h.openai.created.length > 0);
  assert.deepEqual(new Set(Object.values(await statuses())), new Set(['cancelled']));
});

test('a new subscriber is sent this month’s analysis if it is saved, and the run does not send it again', async () => {
  await save('A00001', MONTH, { analysis: ANALYSIS_TEXT });
  await save('B00002', LAST_MONTH);
  const h = start();
  assert.equal(await h.welcomeSubscriber({ odsCode: 'A00001', subscriptionId: jo }), 'sent-now');
  assert.deepEqual(addresses(h.sent), ['jo@nhs.net']);
  assert.equal(await h.welcomeSubscriber({ odsCode: 'A00001', subscriptionId: jo }), 'next-release', 'not twice');
  assert.equal(await h.welcomeSubscriber({ odsCode: 'B00002', subscriptionId: pat }), 'next-release', 'it only has last month’s');
  assert.equal(await h.welcomeSubscriber({ odsCode: 'C00003', subscriptionId: sam }), 'next-release', 'it has none');
  assert.equal(h.sent.length, 1);

  await h.startRun({ month: MONTH });
  await h.advance();
  assert.deepEqual(h.sent.map((message) => message.to), ['jo@nhs.net', 'sam@nhs.net']);
});

test('a new subscriber’s practice joins this month’s run, even one that has finished', async () => {
  const h = start();
  await h.startRun({ month: MONTH });
  assert.equal(await h.welcomeSubscriber({ odsCode: 'A00001', subscriptionId: jo }), 'in-progress');
  await h.advance();
  h.openai.finish('A00001');
  h.openai.finish('B00002');
  await h.advance();
  assert.equal((await theRun()).status, 'completed');

  const kim = await subscribe(db, 'kim@nhs.net', 'A00001');
  assert.equal(await h.welcomeSubscriber({ odsCode: 'A00001', subscriptionId: kim }), 'sent-now');
  assert.equal(h.sent.at(-1).to, 'kim@nhs.net');
  assert.equal((await jobs()).A00001.emailsSent, 3);

  const lee = await subscribe(db, 'lee@nhs.net', 'C00003');
  assert.equal(await h.welcomeSubscriber({ odsCode: 'C00003', subscriptionId: lee }), 'in-progress');
  assert.deepEqual([(await theRun()).status, (await jobs()).C00003.status], ['running', 'queued']);
  assert.equal(await isRunInProgress(), true);
  await h.advance();
  h.openai.finish('C00003');
  await h.advance();
  assert.equal(h.sent.at(-1).to, 'lee@nhs.net', 'without another summary');
  assert.equal((await theRun()).status, 'completed');
});

test('nobody joins last month’s run once newer data is live, or one that is long over', async () => {
  const h = start();
  await h.startRun({ month: MONTH });
  const lee = await subscribe(db, 'lee@nhs.net', 'C00003');
  Object.assign(h.latest, { id: '2026-11', label: 'November 2026' });
  assert.equal(await h.welcomeSubscriber({ odsCode: 'C00003', subscriptionId: lee }), 'next-release');

  Object.assign(h.latest, { id: '2026-10', label: MONTH });
  await db.query("UPDATE app.analysis_runs SET started_at = now() - interval '46 days'");
  assert.equal(await h.welcomeSubscriber({ odsCode: 'C00003', subscriptionId: lee }), 'next-release');
  assert.equal((await jobs()).C00003, undefined);
});

test('a page says how this month’s analysis is coming on, and nothing about who follows it', async () => {
  const h = start();
  assert.deepEqual(await scheduleStatus('A00001'), { odsCode: 'A00001', scheduled: true, currentRun: null });
  await h.startRun({ month: MONTH });
  await h.advance();
  assert.deepEqual(await scheduleStatus('A00001'), { odsCode: 'A00001', scheduled: true, currentRun: { month: MONTH, status: 'preparing' } });
  assert.deepEqual(await scheduleStatus('C00003'), { odsCode: 'C00003', scheduled: false, currentRun: { month: MONTH, status: 'not-included' } });
  h.openai.finish('A00001');
  await h.advance();
  assert.equal((await scheduleStatus('A00001')).currentRun.status, 'ready');
});

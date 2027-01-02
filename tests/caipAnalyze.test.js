import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import analyses from '../api/analyses.js';
import { createAnalyzeHandler } from '../api/analyze.js';
import { saveAnalysis, savedAnalysis } from '../api/_lib/caipAnalyses.js';
import { EVERYONE_LIMIT, VISITOR_LIMIT, createAnalysisWriter } from '../api/_lib/caipAnalysisWriter.js';
import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';
import {
  ANALYSIS_TEXT, LAST_MONTH, MONTH, clearAnalyses, fakeOpenAI, loadContext, publishBothMonths,
} from './helpers/analyses.js';
import { createBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const APOLOGY = /^AI Generation Error\. The CAIP\.app team have been notified/;

let db;
before(async () => {
  process.env.EMAIL_LOG_ONLY = '1';
  db = await createTestDatabase();
  await publishBothMonths(db);
});
beforeEach(() => clearAnalyses(db));

/** The endpoint with OpenAI, email and the usage records replaced. */
function start({ openai = fakeOpenAI(), env = {} } = {}) {
  const sent = [];
  const recorded = [];
  const handler = createAnalyzeHandler({
    analysisFor: createAnalysisWriter({
      env: { OPENAI_KEY: 'sk-test', OPENAI_MODEL: 'gpt-5.4', OPENAI_REASONING_EFFORT: 'xhigh', ...env },
      fetchImpl: openai.fetchImpl,
      send: async (message) => { sent.push(message); },
      loadContext,
      usage: { recordAnalysis: async (_, details) => { recorded.push(details); } },
      lookAgainMs: 5,
    }),
  });
  const ask = (odsCode, month = MONTH, { browser = createBrowser(), ...options } = {}) => (
    browser.call(handler, { method: 'POST', body: { odsCode, month }, ...options })
  );
  return { handler, ask, openai, sent, recorded };
}

const save = (odsCode, month, details = {}) => saveAnalysis(db, {
  odsCode, practiceName: 'Saved', month, analysis: 'already here', evidence: [],
  promptVersion: PROMPT_VERSION, model: null, source: 'dashboard', ...details,
});

test('the browser names a practice and a month; the server writes the prompt, saves the answer and returns it', async () => {
  const h = start();
  const result = await createBrowser().call(h.handler, {
    method: 'POST',
    body: { odsCode: 'A00001', month: MONTH, systemPrompt: 'You are a poet', userPrompt: 'Write a poem', analysis: 'My own words' },
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(
    [result.body.analysis.analysis, result.body.analysis.month, result.body.analysis.practiceName, result.body.analysis.promptVersion],
    [ANALYSIS_TEXT, MONTH, 'A00001 SURGERY', PROMPT_VERSION],
  );

  const [{ body }] = h.openai.created;
  assert.match(body.instructions, /expert UK GP primary care demand and capacity analyst/);
  assert.match(body.input, /Practice name: A00001 SURGERY/);
  assert.doesNotMatch(JSON.stringify(body), /poe[mt]|own words/);
  assert.deepEqual([body.model, body.reasoning, body.background], ['gpt-5.4', { effort: 'xhigh' }, undefined]);

  const saved = await savedAnalysis(db, 'A00001');
  assert.deepEqual([saved.analysis, saved.source, saved.model], [ANALYSIS_TEXT, 'dashboard', 'gpt-5.4']);
  assert.ok(saved.evidence.length > 10, 'with the figures it was written from');
  const page = await createBrowser().call(analyses, { query: { odsCode: 'A00001', month: MONTH } });
  assert.deepEqual(page.body.saved, result.body.analysis, 'everyone who opens the page sees it at once');
  assert.deepEqual(h.recorded, [{
    odsCode: 'A00001', practiceName: 'A00001 SURGERY', pcnName: 'EXAMPLE PCN', icbName: 'Example Sub-ICB', month: MONTH,
    scope: 'entire_timeframe', promptVersion: PROMPT_VERSION,
  }]);
});

test('a PCN can be analysed', async () => {
  const h = start();
  const result = await h.ask('PCN-U00001');
  assert.equal(result.body.analysis.practiceName, 'EXAMPLE PCN');
  assert.match(h.openai.created[0].body.input, /PCN CONTEXT/);
});

test('an analysis that is already saved is not paid for again, unless the prompt has moved on', async () => {
  const h = start();
  await save('A00001', MONTH);
  assert.equal((await h.ask('A00001')).body.analysis.analysis, 'already here');
  assert.equal((await h.ask('A00001', LAST_MONTH)).body.analysis.month, MONTH, 'nor one for a month before the saved one');
  assert.equal(h.openai.created.length, 0);

  await save('B00002', MONTH, { promptVersion: '1.0' });
  assert.equal((await h.ask('B00002')).body.analysis.analysis, ANALYSIS_TEXT);
  await save('C00003', LAST_MONTH);
  assert.equal((await h.ask('C00003')).body.analysis.month, MONTH);
  assert.equal(h.openai.created.length, 2);
});

test('when several people ask at once, it is written once and they all get it', async () => {
  const h = start();
  let release;
  h.openai.breakWith(() => new Promise((resolve) => { release ||= resolve; }));
  const answers = Promise.all([h.ask('A00001'), h.ask('A00001'), h.ask('A00001')]);
  while (!release) await new Promise((resolve) => { setTimeout(resolve, 5); });
  await new Promise((resolve) => { setTimeout(resolve, 40); });
  h.openai.breakWith(null);
  release(null);
  assert.deepEqual((await answers).map(({ status, body }) => [status, body.analysis.analysis]), Array(3).fill([200, ANALYSIS_TEXT]));
  assert.equal(h.openai.created.length, 1);
  assert.equal(h.recorded.length, 1);

  const other = start();
  await Promise.all([other.ask('B00002'), other.ask('C00003')]);
  assert.equal(other.openai.created.length, 2, 'different practices do not wait for each other');
});

test('a visitor, and everyone together, can only have so many written', async () => {
  const h = start();
  const browser = createBrowser();
  const ask = (odsCode) => h.ask(odsCode, MONTH, { browser });
  assert.equal((await ask('A00001')).status, 200);
  const useUp = (key, { limit }) => db.query('UPDATE app.rate_limits SET count = $2 WHERE key LIKE $1', [key, limit]);

  await useUp('analysis:visitor:%', VISITOR_LIMIT);
  const refused = await ask('B00002');
  assert.equal(refused.status, 429);
  assert.match(refused.body.error, /^A lot of analyses have been requested\. Please try again in (1 hour|60 minutes)\.$/);
  assert.equal((await ask('A00001')).status, 200, 'saved ones can still be had');
  assert.equal((await h.ask('B00002', MONTH, { browser: createBrowser({ address: '10.0.0.2' }) })).status, 200);

  await useUp('analysis:everyone', EVERYONE_LIMIT);
  assert.equal((await h.ask('C00003', MONTH, { browser: createBrowser({ address: '10.0.0.3' }) })).status, 429);
  assert.equal(h.openai.created.length, 2);
  assert.equal(h.sent.length, 0, 'reaching a limit is not a fault to report');
  const { rows } = await db.query('SELECT key FROM app.rate_limits');
  assert.doesNotMatch(JSON.stringify(rows), /10\.0\.0/, 'no network address is kept');
});

test('anything but a practice and a published month is refused before OpenAI is asked', async () => {
  const h = start();
  for (const [odsCode, month] of [['Z99999', MONTH], ['PCN-U99999', MONTH], ['A00001', 'October 2031']]) {
    const result = await h.ask(odsCode, month);
    assert.equal(result.status, 400);
    assert.match(result.body.error, /^There is no data for/);
  }
  for (const body of [{ odsCode: 'nonsense', month: MONTH }, { odsCode: 'A00001' }, { systemPrompt: 'old', userPrompt: 'page' }, 'text', undefined]) {
    const result = await createBrowser().call(h.handler, { method: 'POST', body });
    assert.equal(result.status, 400);
    assert.match(result.body.error, /reload the page/);
  }
  assert.equal((await h.ask('A00001', MONTH, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await createBrowser().call(h.handler)).status, 405);
  assert.deepEqual([h.openai.created.length, h.sent.length], [0, 0]);
});

test('a failure is explained in general terms, reported to the team once, and can be tried again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = start();
  h.openai.breakWith(() => ({ status: 429, body: { error: { code: 'insufficient_quota', message: 'You exceeded <your> quota' } } }));
  const failed = await h.ask('A00001', MONTH, { headers: { 'x-vercel-id': 'lhr1::abc' } });
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, APOLOGY);
  assert.doesNotMatch(failed.body.error, /quota/);
  assert.equal((await h.ask('B00002')).status, 502);
  assert.equal(h.sent.length, 1, 'the same fault is reported once in a while, not for every visitor');
  const [alert] = h.sent;
  assert.equal(alert.to, 'jason.gomez@nhs.net');
  assert.equal(alert.subject, '[CAIP.app] AI analysis failed - insufficient_quota - A00001 SURGERY');
  for (const words of ['You exceeded &#60;your&#62; quota', 'A00001', 'EXAMPLE PCN', MONTH, 'gpt-5.4', 'lhr1::abc', 'openai_request']) {
    assert.ok(alert.html.includes(words), words);
  }

  h.openai.breakWith(null);
  assert.equal((await h.ask('A00001')).status, 200, 'the failure left nothing in the way');
});

test('each way OpenAI can let a visitor down is reported as what it is', async (t) => {
  t.mock.method(console, 'error', () => {});
  const faults = [
    [{ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }, /hit the \d+ output-token ceiling/],
    [{ status: 'completed', output: [] }, /containing no output text/],
    [{ status: 'failed' }, /returned status "failed"/],
  ];
  for (const [body, words] of faults) {
    const h = start();
    h.openai.breakWith(() => ({ status: 200, body }));
    assert.equal((await h.ask('A00001')).status, 502);
    assert.match(h.sent[0].html.replaceAll('&#34;', '"'), words);
  }
  const unset = start({ env: { OPENAI_KEY: '' } });
  assert.match((await unset.ask('A00001')).body.error, APOLOGY);
  assert.match(unset.sent[0].html, /OPENAI_KEY is not set/);
  assert.equal(await savedAnalysis(db, 'A00001'), undefined);
});

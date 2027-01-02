import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EMAIL_LIMITS, createEmailAnalysisHandler } from '../api/email-analysis.js';
import { saveAnalysis, savedAnalysis } from '../api/_lib/caipAnalyses.js';
import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';
import { LAST_MONTH, clearAnalyses, loadContext, publishBothMonths } from './helpers/analyses.js';
import { createBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const ANALYSIS = `**Overall:** A hybrid access model with strong same-day capacity.

## Whats working well
- **DNA rate:** 2.9% is low.
- Clinically urgent appointments are seen on the same day.

## Room for improvement
- The missed call rate is 27.2%.

## Actions / Considerations
1. Review callback capacity; see [NHS England guidance](https://www.england.nhs.uk/gp/) and [this site](https://evil.example.com/login).
2. <script>alert('x')</script> Keep the same-day model.`;

const EVIDENCE = [
  { key: 'dnaPct', value: 2.9, percentile: 18 },
  { key: 'missedCallPct', value: 27.2, percentile: 82 },
];

let db;
before(async () => {
  db = await createTestDatabase();
  await publishBothMonths(db);
});
beforeEach(async () => {
  await clearAnalyses(db);
  await save();
});

async function save(details = {}) {
  await saveAnalysis(db, {
    odsCode: 'A00001', practiceName: 'Example Medical Practice', month: LAST_MONTH, analysis: ANALYSIS, evidence: EVIDENCE,
    promptVersion: PROMPT_VERSION, model: null, source: 'dashboard', ...details,
  });
  await db.query("UPDATE app.analyses SET generated_at = '2026-11-01T10:15:00Z'");
}

/** The endpoint with email replaced, and what was sent. */
function start({ configured = true, send } = {}) {
  const sent = [];
  const handler = createEmailAnalysisHandler({
    send: async (message) => { await send?.(message); sent.push(message); },
    emailConfigured: () => configured,
    loadContext,
  });
  const post = (body = {}, { browser = createBrowser(), ...options } = {}) => (
    browser.call(handler, { method: 'POST', body: { to: 'jo.bloggs@nhs.net', odsCode: 'A00001', ...body }, ...options })
  );
  return { handler, post, sent };
}

test('the saved analysis is emailed as a branded report with its figures', async () => {
  const h = start();
  const result = await h.post();
  assert.deepEqual([result.status, result.body], [200, { ok: true }]);
  assert.equal(result.headers['cache-control'], 'private, no-store');

  const [message] = h.sent;
  assert.equal(message.to, 'jo.bloggs@nhs.net');
  assert.equal(message.from, undefined, 'it comes from the usual sender');
  assert.equal(message.subject, 'CAIP Analysis: Example Medical Practice (A00001)');
  for (const words of [
    /\/email-logo\.png/, /CAIP Analysis/, /Whats working well/, /Room for improvement/, /Actions \/ Considerations/,
    /Analysis data: September 2026/, /Generated 1 Nov 2026/, /18th/, /\?practice=A00001/,
    /Sent to <strong[^>]*>jo\.bloggs@nhs\.net<\/strong>/,
  ]) assert.match(message.html, words);
  // Each figure sits once, with the finding that cites it, as on the page.
  assert.equal((message.html.match(/Did not attend \(DNA\) rate/g) || []).length, 1);
  assert.equal((message.html.match(/>Missed call rate</g) || []).length, 1);
  assert.doesNotMatch(message.html, /Analysis may be outdated/);
  assert.match(message.text, /01 {2}WHATS WORKING WELL/);
  assert.match(message.text, /Did not attend \(DNA\) rate: 2\.90% \(18th national percentile\)/);
});

test('the browser cannot supply the words or the figures', async () => {
  const h = start();
  await h.post({ analysis: 'My own words', evidence: [{ key: 'dnaPct', value: 99, percentile: 99 }] });
  assert.doesNotMatch(h.sent[0].html, /My own words|99th/);
});

test('the words are escaped, and only NHS, GOV.UK and CAIP links can be followed', async () => {
  const h = start();
  await h.post();
  const [{ html, text }] = h.sent;
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /href="https:\/\/www\.england\.nhs\.uk\/gp\/"/);
  assert.doesNotMatch(html, /evil\.example\.com/);
  assert.match(html, /this site/);
  assert.match(text, /NHS England guidance \(https:\/\/www\.england\.nhs\.uk\/gp\/\)/);
  assert.doesNotMatch(text, /evil\.example\.com/);
});

test('an analysis saved without its figures is given them first, and keeps them', async () => {
  await save({ evidence: [] });
  const h = start();
  await h.post();
  const { evidence } = await savedAnalysis(db, 'A00001');
  assert.ok(evidence.length > 2);
  assert.match(h.sent[0].html, /national percentile/);
});

test('one from an older prompt says that it may be out of date', async () => {
  await save({ promptVersion: '1.0' });
  const h = start();
  await h.post();
  assert.match(h.sent[0].html, /Analysis may be outdated/);
});

test('only @nhs.net and nhs.uk inboxes can receive one', async () => {
  const h = start();
  for (const to of ['someone@gmail.com', 'a.person@nhs.scot', 'a.person@trust.hscni.net', 'x@nhs.net,y@gmail.com', 'x@nhsxnet', '', null, ['x@nhs.net', 'y@nhs.net']]) {
    const result = await h.post({ to });
    assert.deepEqual([result.status, result.body.error], [400, 'Enter an @nhs.net or nhs.uk email address.'], String(to));
  }
  assert.equal(h.sent.length, 0);
  for (const to of ['someone@stoke.nhs.uk', ' SOMEONE@NHS.NET ']) assert.equal((await h.post({ to })).status, 200);
  assert.equal(h.sent[1].to, 'someone@nhs.net');
});

test('other methods, other sites, nonsense and practices with nothing saved are refused', async () => {
  const h = start();
  const get = await createBrowser().call(h.handler);
  assert.deepEqual([get.status, get.headers.allow], [405, 'POST']);
  assert.equal((await h.post({}, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await h.post({ odsCode: '../x' })).status, 400);
  assert.equal((await createBrowser().call(h.handler, { method: 'POST', body: '{bad json' })).status, 400);
  const missing = await h.post({ odsCode: 'B00002' });
  assert.equal(missing.status, 404);
  assert.match(missing.body.error, /Generate it again, then retry/);
  assert.equal(h.sent.length, 0);
});

test('one inbox cannot be flooded, one network cannot write to many, and the counts name nobody', async () => {
  const h = start();
  const [forInbox, forNetwork] = EMAIL_LIMITS('', '');
  for (let index = 0; index < forInbox.limit; index += 1) assert.equal((await h.post()).status, 200);
  assert.equal((await h.post()).status, 429);
  assert.equal((await h.post({ to: 'someone.else@nhs.net' })).status, 200);

  const browser = createBrowser({ address: '203.0.113.7' });
  for (let index = 0; index < forNetwork.limit; index += 1) {
    assert.equal((await h.post({ to: `person.${index}@nhs.net` }, { browser })).status, 200);
  }
  assert.equal((await h.post({ to: 'one.more@nhs.net' }, { browser })).status, 429);
  assert.equal((await h.post({ to: 'one.more@nhs.net' }, { browser: createBrowser({ address: '198.51.100.4' }) })).status, 200);

  const { rows } = await db.query('SELECT key FROM app.rate_limits');
  assert.doesNotMatch(JSON.stringify(rows), /@|bloggs|203\.0\.113/);
});

test('a missing provider and a refused email are explained without the details', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await start({ configured: false }).post()).status, 503);
  const refused = await start({
    send: async () => { throw Object.assign(new Error('Resend send failed (403): jo.bloggs@nhs.net'), { status: 403 }); },
  }).post();
  assert.deepEqual([refused.status, refused.body.error], [502, 'The email could not be sent. Please try again shortly.']);
  assert.ok(console.error.mock.calls.every(({ arguments: words }) => !words.join(' ').includes('jo.bloggs')));
});

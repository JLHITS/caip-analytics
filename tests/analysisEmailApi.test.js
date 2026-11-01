import test from 'node:test';
import assert from 'node:assert/strict';

import { ANALYSIS_EMAIL_RATE_LIMITS, createAnalysisEmailHandler } from '../api/email-analysis.js';
import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';

const ANALYSIS = `**Overall:** A hybrid access model with strong same-day capacity.

## Whats working well
- **DNA rate:** 2.9% is low.
- Clinically urgent appointments are seen on the same day.

## Room for improvement
- The missed call rate is 27.2%.

## Actions / Considerations
1. Review callback capacity; see [NHS England guidance](https://www.england.nhs.uk/gp/) and [this site](https://evil.example.com/login).
2. <script>alert('x')</script> Keep the same-day model.`;

const savedAnalysis = (overrides = {}) => ({
  odsCode: 'G82006',
  practiceName: 'Example Medical Practice',
  month: 'September 2026',
  cacheKey: 'entire_timeframe',
  scope: 'entire_timeframe',
  analysis: ANALYSIS,
  generatedAt: new Date('2026-11-01T10:15:00Z'),
  promptVersion: PROMPT_VERSION,
  ...overrides,
});

const EVIDENCE = [
  { key: 'dnaPct', value: 2.9, percentile: 18 },
  { key: 'missedCallPct', value: 27.2, percentile: 82 },
];

/** Minimal in-memory Firestore covering the calls the handler makes. */
function fakeDb(docs = {}) {
  const store = new Map(Object.entries(docs));
  const snapshot = path => ({ exists: store.has(path), data: () => store.get(path) });
  return {
    store,
    collection: name => ({
      doc: id => ({ path: `${name}/${id}`, get: async () => snapshot(`${name}/${id}`) }),
    }),
    async runTransaction(work) {
      const writes = [];
      const result = await work({
        get: async ref => snapshot(ref.path),
        set: (ref, data) => writes.push([ref.path, data]),
      });
      writes.forEach(([path, data]) => store.set(path, data));
      return result;
    },
  };
}

function harness({ docs = { 'caip-analyses/G82006_entire_timeframe': savedAnalysis() }, sendImpl, configured = true, getDb, now } = {}) {
  const db = fakeDb(docs);
  const sent = [];
  const handler = createAnalysisEmailHandler({
    getDb: getDb || (() => db),
    send: async message => {
      sent.push(message);
      return sendImpl ? sendImpl(message) : { id: 'email-1', provider: 'resend' };
    },
    emailConfigured: () => configured,
    env: { ANALYSIS_EMAIL_RATE_LIMIT_SALT: 'test-salt' },
    now: now || (() => Date.UTC(2026, 10, 1, 10, 30)),
    logger: { error() {}, info() {} },
  });
  return { db, sent, handler };
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
}

const request = (body, headers = {}) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    host: 'caip.app',
    origin: 'https://caip.app',
    'x-forwarded-for': '203.0.113.7',
    ...headers,
  },
  body,
});

const validBody = (overrides = {}) => ({
  to: 'jo.bloggs@nhs.net',
  odsCode: 'G82006',
  cacheKey: 'entire_timeframe',
  evidence: EVIDENCE,
  evidenceMonth: 'September 2026',
  ...overrides,
});

async function call(handler, req) {
  const res = response();
  await handler(req, res);
  return res;
}

test('emails the saved analysis as a branded report with its figures', async () => {
  const { handler, sent } = harness();
  const res = await call(handler, request(validBody()));

  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, { ok: true });
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
  assert.equal(sent.length, 1);

  const [message] = sent;
  assert.equal(message.to, 'jo.bloggs@nhs.net');
  // Sent from the configured sender (alerts@caip.app), like other user emails.
  assert.equal(message.from, undefined);
  assert.equal(message.subject, 'CAIP Analysis: Example Medical Practice (G82006)');
  assert.match(message.html, /\/email-logo\.png/);
  assert.match(message.html, /CAIP Analysis/);
  assert.match(message.html, /Whats working well/);
  assert.match(message.html, /Room for improvement/);
  assert.match(message.html, /Actions \/ Considerations/);
  assert.match(message.html, /Analysis data: September 2026/);
  assert.match(message.html, /Generated 1 Nov 2026/);
  // Each figure sits once, with the finding that cites it, as on the page.
  assert.equal((message.html.match(/Did not attend \(DNA\) rate/g) || []).length, 1);
  assert.equal((message.html.match(/>Missed call rate</g) || []).length, 1);
  assert.match(message.html, /18th/);
  assert.match(message.html, /\?practice=G82006/);
  assert.match(message.html, /Sent to <strong[^>]*>jo\.bloggs@nhs\.net<\/strong>/);
  assert.doesNotMatch(message.html, /Analysis may be outdated/);
  assert.match(message.text, /01 {2}WHATS WORKING WELL/);
  assert.match(message.text, /Did not attend \(DNA\) rate: 2\.90% \(18th national percentile\)/);
});

test('model output is escaped and only NHS, GOV.UK or CAIP links stay clickable', async () => {
  const { handler, sent } = harness();
  await call(handler, request(validBody()));
  const [{ html, text }] = sent;

  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /href="https:\/\/www\.england\.nhs\.uk\/gp\/"/);
  assert.doesNotMatch(html, /evil\.example\.com/);
  assert.match(html, /this site/);
  assert.match(text, /NHS England guidance \(https:\/\/www\.england\.nhs\.uk\/gp\/\)/);
  assert.doesNotMatch(text, /evil\.example\.com/);
});

test('only @nhs.net and nhs.uk recipients are accepted, before anything is read or sent', async () => {
  let reads = 0;
  const { handler, sent } = harness({ getDb: () => { reads += 1; return fakeDb(); } });
  for (const to of ['someone@gmail.com', 'a.person@nhs.scot', 'a.person@trust.hscni.net', 'x@nhs.net,y@gmail.com', 'x@nhsxnet', '', undefined]) {
    const res = await call(handler, request(validBody({ to })));
    assert.equal(res.statusCode, 400, String(to));
    assert.equal(res.body.error, 'Enter an @nhs.net or nhs.uk email address.');
  }
  for (const to of ['someone@stoke.nhs.uk', 'SOMEONE@NHS.NET']) {
    const res = await call(handler, request(validBody({ to })));
    assert.notEqual(res.statusCode, 400, to);
  }
  assert.equal(reads, 2);
  assert.equal(sent.length, 0);
});

test('wrong methods, non-JSON bodies, cross-site posts and malformed input are refused', async () => {
  const { handler, sent } = harness();

  const get = await call(handler, { method: 'GET', headers: {} });
  assert.equal(get.statusCode, 405);
  assert.equal(get.headers.Allow, 'POST');

  assert.equal((await call(handler, request(validBody(), { 'content-type': 'text/plain' }))).statusCode, 415);
  assert.equal((await call(handler, request(validBody(), { origin: 'https://evil.example.com' }))).statusCode, 403);
  assert.equal((await call(handler, request(validBody(), { 'sec-fetch-site': 'cross-site' }))).statusCode, 403);
  assert.equal((await call(handler, request('{bad json'))).statusCode, 400);
  assert.equal((await call(handler, request(validBody({ odsCode: '../x' })))).statusCode, 400);
  assert.equal((await call(handler, request(validBody({ cacheKey: 'a/b' })))).statusCode, 400);
  assert.equal((await call(handler, request(validBody({ evidence: 'lots' })))).statusCode, 400);
  assert.equal((await call(handler, request(validBody({ evidence: Array(41).fill(EVIDENCE[0]) })))).statusCode, 400);
  assert.equal(sent.length, 0);
});

test('a missing or mismatched saved analysis is reported, not emailed', async () => {
  const { handler, sent } = harness({
    docs: { 'caip-analyses/A12345_entire_timeframe': savedAnalysis({ odsCode: 'B99999' }) },
  });
  assert.equal((await call(handler, request(validBody()))).statusCode, 404);
  assert.equal((await call(handler, request(validBody({ odsCode: 'A12345' })))).statusCode, 404);
  assert.equal(sent.length, 0);
});

test('legacy month-keyed analyses resolve to their saved document', async () => {
  const { handler, sent } = harness({
    docs: { 'caip-analyses/G82006_August_2026': savedAnalysis({ month: 'August 2026', cacheKey: 'August 2026' }) },
  });
  const res = await call(handler, request(validBody({ cacheKey: 'August 2026', evidenceMonth: null, evidence: [] })));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.match(sent[0].html, /Analysis data: August 2026/);
});

test('figures from a different month than the analysis are left out', async () => {
  const { handler, sent } = harness();
  await call(handler, request(validBody({ evidenceMonth: 'August 2026' })));
  assert.doesNotMatch(sent[0].html, /Related figure/);
  assert.doesNotMatch(sent[0].html, /national percentile/);
});

test('an analysis from an older prompt version carries the outdated notice', async () => {
  const { handler, sent } = harness({
    docs: { 'caip-analyses/G82006_entire_timeframe': savedAnalysis({ promptVersion: '1.0' }) },
  });
  await call(handler, request(validBody()));
  assert.match(sent[0].html, /Analysis may be outdated/);
});

test('one mailbox cannot be flooded, and the counters hold no raw address or IP', async () => {
  let clock = Date.UTC(2026, 10, 1, 10, 0);
  const { handler, sent, db } = harness({ now: () => clock });
  const recipientLimit = ANALYSIS_EMAIL_RATE_LIMITS.find(rule => rule.scope === 'recipient').limit;

  for (let i = 0; i < recipientLimit; i += 1) {
    assert.equal((await call(handler, request(validBody()))).statusCode, 200);
  }
  const blocked = await call(handler, request(validBody()));
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers['Retry-After']) > 0);
  assert.equal((await call(handler, request(validBody({ to: 'someone.else@nhs.net' })))).statusCode, 200);

  clock += 60 * 60_000;
  assert.equal((await call(handler, request(validBody()))).statusCode, 200);
  assert.equal(sent.length, recipientLimit + 2);

  const counters = JSON.stringify([...db.store.entries()].filter(([path]) => path.startsWith('analysisEmailRateLimits/')));
  assert.doesNotMatch(counters, /jo\.bloggs|203\.0\.113\.7/);
});

test('one network cannot mail many NHS inboxes', async () => {
  const { handler } = harness();
  const networkLimit = ANALYSIS_EMAIL_RATE_LIMITS.find(rule => rule.scope === 'network').limit;
  for (let i = 0; i < networkLimit; i += 1) {
    assert.equal((await call(handler, request(validBody({ to: `person.${i}@nhs.net` })))).statusCode, 200);
  }
  assert.equal((await call(handler, request(validBody({ to: 'one.more@nhs.net' })))).statusCode, 429);
  const elsewhere = await call(handler, request(validBody({ to: 'one.more@nhs.net' }), { 'x-forwarded-for': '198.51.100.4' }));
  assert.equal(elsewhere.statusCode, 200);
});

test('configuration and provider failures return safe messages', async () => {
  const unconfigured = harness({ configured: false });
  assert.equal((await call(unconfigured.handler, request(validBody()))).statusCode, 503);

  const noDb = harness({ getDb: () => { throw new Error('FIREBASE_SERVICE_ACCOUNT env var is not set.'); } });
  const noDbRes = await call(noDb.handler, request(validBody()));
  assert.equal(noDbRes.statusCode, 503);
  assert.doesNotMatch(noDbRes.body.error, /FIREBASE/);

  const failing = harness({ sendImpl: () => { throw new Error('Resend send failed (403): domain not verified'); } });
  const failed = await call(failing.handler, request(validBody()));
  assert.equal(failed.statusCode, 502);
  assert.equal(failed.body.error, 'The email could not be sent. Please try again shortly.');
});

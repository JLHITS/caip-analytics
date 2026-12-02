import test from 'node:test';
import assert from 'node:assert/strict';

import { MAX_PRACTICES_PER_EMAIL, createCaipScheduleHandler } from '../api/caip-schedule.js';
import { subscriptionIdFor } from '../api/_lib/caipScheduleStore.js';
import { createFakeFirestore } from './helpers/fakeFirestore.js';

const START = Date.UTC(2026, 11, 2, 9, 0);

function harness({ initial = {}, firstAnalysis = 'next-release', configured = true } = {}) {
  const db = createFakeFirestore(initial);
  const sent = [];
  let clock = START;
  const confirmations = [];
  const handler = createCaipScheduleHandler({
    getDb: () => db,
    send: async (message) => { sent.push(message); return { id: `email-${sent.length}` }; },
    emailConfigured: () => configured,
    scheduler: {
      onSubscriptionConfirmed: async (args) => { confirmations.push(args); return firstAnalysis; },
      getPracticeStatus: async odsCode => ({ odsCode, scheduled: Boolean(db.get(`caipSchedules/${odsCode}`)?.active) }),
    },
    env: { CAIP_SCHEDULE_SALT: 'test-salt' },
    now: () => clock,
    appUrl: 'https://caip.app',
    logger: { error() {}, info() {} },
  });
  return {
    db,
    sent,
    confirmations,
    handler,
    advance: (ms) => { clock += ms; },
  };
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    redirectedTo: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    redirect(code, url) { this.statusCode = code; this.redirectedTo = url; return this; },
  };
}

const post = (body, { ip = '203.0.113.7', query = {} } = {}) => ({
  method: 'POST',
  query,
  headers: { 'content-type': 'application/json', host: 'caip.app', origin: 'https://caip.app', 'x-forwarded-for': ip },
  body,
});

async function call(handler, req) {
  const res = response();
  await handler(req, res);
  return res;
}

const codeFrom = message => message.subject.match(/^(\d{6})/)[1];

async function subscribe(h, email, odsCode = 'A81002', practiceName = 'Queens Park Medical Centre') {
  const requested = await call(h.handler, post({ action: 'request-code', email, odsCode, practiceName }, { ip: `198.51.100.${h.sent.length + 1}` }));
  assert.equal(requested.statusCode, 200, JSON.stringify(requested.body));
  const code = codeFrom(h.sent.at(-1));
  return call(h.handler, post({ action: 'confirm', email, odsCode, code }));
}

test('a confirmation code is emailed to an NHS address and stored only as a hash', async () => {
  const h = harness();
  const res = await call(h.handler, post({ action: 'request-code', email: 'Jo.Bloggs@NHS.net', odsCode: 'a81002', practiceName: 'Queens Park <b>Medical</b> Centre' }));

  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, { ok: true, expiresInMinutes: 15 });
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].to, 'jo.bloggs@nhs.net');
  const code = codeFrom(h.sent[0]);
  assert.match(h.sent[0].text, new RegExp(`Your confirmation code is ${code}`));
  // Markup in the practice name never reaches the email as markup.
  assert.match(h.sent[0].html, /Queens Park b Medical \/b Centre \(A81002\)/);
  assert.doesNotMatch(h.sent[0].html, /<b>Medical/);

  const stored = h.db.get(`caipScheduleSubscriptions/${subscriptionIdFor('jo.bloggs@nhs.net', 'A81002')}`);
  assert.equal(stored.status, 'pending');
  assert.equal(stored.email, 'jo.bloggs@nhs.net');
  assert.equal(stored.odsCode, 'A81002');
  assert.notEqual(stored.codeHash, code);
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(`"${code}"`));
  assert.equal(h.db.get('caipSchedules/A81002'), undefined, 'nothing is scheduled until the code is confirmed');
});

test('only @nhs.net and nhs.uk addresses and real practice codes are accepted', async () => {
  const h = harness();
  for (const email of ['jo@gmail.com', 'jo@nhs.uk.example.com', 'jo@nhs.scot', 'a@nhs.net,b@nhs.net']) {
    const res = await call(h.handler, post({ action: 'request-code', email, odsCode: 'A81002' }));
    assert.equal(res.statusCode, 400, email);
  }
  const badOds = await call(h.handler, post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'U12345X' }));
  assert.equal(badOds.statusCode, 400);
  const trust = await call(h.handler, post({ action: 'request-code', email: 'jo@stoke.nhs.uk', odsCode: 'A81002' }));
  assert.equal(trust.statusCode, 200);
  assert.equal(h.sent.length, 1);
});

test('confirming the code activates the subscription and creates the practice schedule', async () => {
  const h = harness({ firstAnalysis: 'in-progress' });
  const res = await subscribe(h, 'jo@nhs.net');

  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, {
    ok: true,
    alreadyActive: false,
    joinedExisting: false,
    firstAnalysis: 'in-progress',
    practiceName: 'Queens Park Medical Centre',
  });
  const schedule = h.db.get('caipSchedules/A81002');
  assert.equal(schedule.active, true);
  assert.equal(schedule.activeSubscribers, 1);
  assert.equal(h.confirmations.length, 1);
  assert.deepEqual(h.confirmations[0], { odsCode: 'A81002', subscriptionId: subscriptionIdFor('jo@nhs.net', 'A81002') });

  const welcome = h.sent.at(-1);
  assert.match(welcome.subject, /Monthly CAIP Analysis set up for Queens Park Medical Centre \(A81002\)/);
  assert.match(welcome.text, /being prepared now/);
  assert.match(welcome.text, /api\/caip-schedule\?unsubscribe=[a-f0-9]{48}/);
});

test('a second person joins the existing schedule instead of creating another run', async () => {
  const h = harness();
  await subscribe(h, 'jo@nhs.net');
  const second = await subscribe(h, 'sam@nhs.net');

  assert.equal(second.body.joinedExisting, true);
  assert.equal(second.body.alreadyActive, false);
  assert.equal(h.db.list('caipSchedules').length, 1);
  assert.equal(h.db.get('caipSchedules/A81002').activeSubscribers, 2);
  assert.match(h.sent.at(-1).text, /already had a monthly analysis set up/);

  // Confirming again for the same practice does not count the person twice.
  h.advance(2 * 60_000);
  const again = await subscribe(h, 'jo@nhs.net');
  assert.equal(again.body.alreadyActive, true);
  assert.equal(h.db.get('caipSchedules/A81002').activeSubscribers, 2);
});

test('wrong codes are counted and lock the code after five attempts', async () => {
  const h = harness();
  await call(h.handler, post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'A81002' }));
  const code = codeFrom(h.sent[0]);
  const wrong = code === '000000' ? '111111' : '000000';

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const res = await call(h.handler, post({ action: 'confirm', email: 'jo@nhs.net', odsCode: 'A81002', code: wrong }));
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.reason, 'invalid');
  }
  const fifth = await call(h.handler, post({ action: 'confirm', email: 'jo@nhs.net', odsCode: 'A81002', code: wrong }));
  assert.equal(fifth.body.reason, 'locked');
  const correctTooLate = await call(h.handler, post({ action: 'confirm', email: 'jo@nhs.net', odsCode: 'A81002', code }));
  assert.equal(correctTooLate.body.reason, 'locked');
  assert.equal(h.db.get('caipSchedules/A81002'), undefined);
});

test('codes expire after 15 minutes and cannot be re-requested within a minute', async () => {
  const h = harness();
  await call(h.handler, post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'A81002' }));
  const tooSoon = await call(h.handler, post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'A81002' }));
  assert.equal(tooSoon.statusCode, 429);
  assert.equal(h.sent.length, 1);

  h.advance(16 * 60_000);
  const expired = await call(h.handler, post({ action: 'confirm', email: 'jo@nhs.net', odsCode: 'A81002', code: codeFrom(h.sent[0]) }));
  assert.equal(expired.body.reason, 'expired');
});

test('code requests are rate limited per mailbox', async () => {
  const h = harness();
  for (let index = 0; index < 5; index += 1) {
    const res = await call(h.handler, post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'A81002' }, { ip: `192.0.2.${index}` }));
    assert.equal(res.statusCode, 200, `request ${index}`);
    h.advance(61_000);
  }
  const blocked = await call(h.handler, post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'A81002' }, { ip: '192.0.2.99' }));
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers['Retry-After']) > 0);
});

test('one address can follow a limited number of practices', async () => {
  const initial = {};
  for (let index = 0; index < MAX_PRACTICES_PER_EMAIL; index += 1) {
    initial[`caipScheduleSubscriptions/s${index}`] = { email: 'pcn@nhs.net', odsCode: `B${String(10000 + index)}`, status: 'active' };
  }
  const h = harness({ initial });
  const res = await call(h.handler, post({ action: 'request-code', email: 'pcn@nhs.net', odsCode: 'A81002' }));
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /up to 20 practices/);
});

test('an emailed unsubscribe link only shows a confirmation page; the button stops the emails', async () => {
  const h = harness();
  await subscribe(h, 'jo@nhs.net');
  await subscribe(h, 'sam@nhs.net');
  const token = h.db.get(`caipScheduleSubscriptions/${subscriptionIdFor('jo@nhs.net', 'A81002')}`).unsubscribeToken;

  const opened = await call(h.handler, { method: 'GET', query: { unsubscribe: token }, headers: {} });
  assert.equal(opened.statusCode, 302);
  assert.equal(opened.redirectedTo, `https://caip.app/?caipUnsubscribe=${token}`);
  assert.equal(h.db.get('caipSchedules/A81002').activeSubscribers, 2, 'a GET never unsubscribes');

  const confirmed = await call(h.handler, post({ action: 'unsubscribe', token }));
  assert.equal(confirmed.statusCode, 200);
  assert.equal(h.db.get('caipSchedules/A81002').activeSubscribers, 1);
  assert.equal(h.db.get('caipSchedules/A81002').active, true);

  const samToken = h.db.get(`caipScheduleSubscriptions/${subscriptionIdFor('sam@nhs.net', 'A81002')}`).unsubscribeToken;
  // RFC 8058 one-click from a mail client: form-encoded POST to the link itself.
  const oneClick = await call(h.handler, {
    method: 'POST',
    query: { unsubscribe: samToken },
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click',
  });
  assert.equal(oneClick.statusCode, 200);
  const schedule = h.db.get('caipSchedules/A81002');
  assert.equal(schedule.activeSubscribers, 0);
  assert.equal(schedule.active, false);

  const reused = await call(h.handler, post({ action: 'unsubscribe', token: 'f'.repeat(48) }));
  assert.equal(reused.statusCode, 404);
});

test('the practice status is public but carries no personal details', async () => {
  const h = harness();
  await subscribe(h, 'jo@nhs.net');
  const res = await call(h.handler, { method: 'GET', query: { odsCode: 'a81002' }, headers: {} });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { odsCode: 'A81002', scheduled: true });
  const bad = await call(h.handler, { method: 'GET', query: { odsCode: 'nope' }, headers: {} });
  assert.equal(bad.statusCode, 400);
});

test('cross-site posts and missing email configuration are refused', async () => {
  const h = harness();
  const crossSite = await call(h.handler, {
    ...post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'A81002' }),
    headers: { 'content-type': 'application/json', host: 'caip.app', origin: 'https://evil.example.com' },
  });
  assert.equal(crossSite.statusCode, 403);

  const unconfigured = harness({ configured: false });
  const res = await call(unconfigured.handler, post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'A81002' }));
  assert.equal(res.statusCode, 503);
});

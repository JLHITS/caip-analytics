import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';
import { createPracticeAccessEventsHandler } from '../api/practice-access-events.js';
import { setDatabase } from '../api/_lib/db/client.js';
import { tidyUp } from '../api/_lib/housekeeping.js';
import { startSelfVerification } from '../api/_lib/practiceAccess/store.js';
import { readEvent, readFeedback } from '../api/_lib/practiceAccess/usage.js';

let db;
let admin;
let emails;
let sendFails;
const handler = createPracticeAccessEventsHandler({
  send: async (message) => {
    emails.push(message);
    if (sendFails) throw new Error('temporary provider failure');
  },
});

before(async () => {
  db = await createTestDatabase();
  admin = await signedInBrowser(db, 'admin@nhs.net', 'admin');
});
beforeEach(async () => {
  setDatabase(db);
  emails = [];
  sendFails = false;
  await db.exec('TRUNCATE app.rate_limits, app.inspector_events, app.inspector_feedback, app.inspector_self_verifications');
});

const visitor = createBrowser();
const post = (body, headers = {}) => visitor.call(handler, {
  method: 'POST', body, headers: { 'content-type': 'application/json', ...headers },
});
const figures = async (query = {}) => (await admin.call(handler, { query })).body;
const rows = async (sql) => (await db.query(sql)).rows;

const identity = { visitorId: 'visitor_abcdefgh', sessionId: 'session_abcdefgh' };
const report = {
  inspectionId: 'inspection_abcdefgh', practiceName: 'Orchard Surgery', odsCode: 'C12345', domain: 'www.orchardsurgery.nhs.uk',
};
const answer = (suffix, extra = {}) => ({
  type: 'feedback', feedbackId: `feedback_${suffix}`, usefulness: 'useful', ...identity, ...report, ...extra,
});

test('only allow-listed, privacy-safe details of an event are kept', async () => {
  const event = readEvent({
    type: 'event',
    eventId: 'event_abcdefgh',
    eventType: 'inspection_completed',
    ...identity,
    inspectionId: 'inspection_abcdefgh',
    odsCode: ' c12345 ',
    practiceName: ' Orchard Surgery\n ',
    domain: 'https://www.orchardsurgery.nhs.uk/private?patient=1',
    overallScore: 109,
    scrollDepth: 88.8,
    durationSeconds: -4,
    cached: 'yes',
    status: 'Complete',
    section: 'not a token!',
    findingsCount: 'many',
    arbitrarySecret: 'must not survive',
    fullUrl: 'https://example.test/?token=secret',
  });
  const { created_at: createdAt, ...kept } = event;
  assert.ok(Math.abs(Date.now() - Date.parse(createdAt)) < 60_000);
  assert.deepEqual(kept, {
    id: 'event_abcdefgh',
    type: 'inspection_completed',
    visitor_id: 'visitor_abcdefgh',
    session_id: 'session_abcdefgh',
    inspection_id: 'inspection_abcdefgh',
    ods_code: 'C12345',
    practice_name: 'Orchard Surgery',
    domain: 'www.orchardsurgery.nhs.uk',
    status: 'complete',
    overall_score: 100,
    score_band: null,
    rule_set_version: null,
    cached: null,
    pages_attempted: null,
    pages_succeeded: null,
    findings_count: null,
    priority_actions_count: null,
    source: null,
    section: null,
    scroll_depth: 89,
    duration_seconds: 0,
    export_format: null,
    error_code: null,
  });
  assert.equal(readEvent({ ...identity, eventType: 'tool_opened', domain: 'not a host' }).domain, null);
  assert.equal(readEvent({ ...identity, eventType: 'tool_opened', overallScore: 61.257 }).overall_score, 61.26);

  const refused = { status: 400 };
  assert.throws(() => readEvent({ ...identity, eventType: 'made_up' }), { ...refused, message: 'eventType is not supported.' });
  assert.throws(() => readEvent({ ...identity, eventType: 'feedback_submitted' }), refused, 'only the server records this');
  assert.throws(() => readEvent({ eventType: 'tool_opened', sessionId: 'session_abcdefgh' }), { ...refused, message: 'visitorId is invalid.' });
  assert.throws(() => readEvent({ ...identity, eventType: 'tool_opened', inspectionId: '<b>' }), { ...refused, message: 'inspectionId is invalid.' });
  assert.throws(
    () => readFeedback({ ...identity, feedbackId: 'feedback_abcdefgh', usefulness: 'maybe' }),
    { ...refused, message: 'usefulness must be useful or not_useful.' },
  );
});

test('an event is recorded once, and administrators see an anonymous record', async () => {
  const event = { type: 'event', eventId: 'event_abcdefgh', eventType: 'report_viewed', ...identity, ...report };
  const first = await post(event);
  assert.deepEqual([first.status, first.body], [201, { ok: true, duplicate: false }]);
  const again = await post(event);
  assert.deepEqual([again.status, again.body], [200, { ok: true, duplicate: true }]);

  const { events } = await figures();
  assert.equal(events.length, 1);
  const { createdAt, ...seen } = events[0];
  assert.equal(typeof createdAt, 'string');
  assert.deepEqual(seen, {
    id: 'event_abcdefgh',
    type: 'report_viewed',
    practiceName: 'Orchard Surgery',
    domain: 'www.orchardsurgery.nhs.uk',
    odsCode: 'C12345',
    visitorId: 'visitor_abcdefgh',
    sessionId: 'session_abcdefgh',
    source: null,
    status: null,
    section: null,
    exportFormat: null,
    scrollDepth: null,
    durationSeconds: null,
  });
  const stored = JSON.stringify(await rows('SELECT * FROM app.inspector_events'));
  assert.equal(/10\.0\.0\.1|Mozilla/.test(stored), false);
});

test('a rating is stored first, and a comment added later is emailed once', async () => {
  const rating = await post(answer('abcdefgh'));
  assert.deepEqual([rating.status, rating.body], [201, { ok: true, stored: true, emailSent: false }]);
  assert.equal(emails.length, 0);

  const comment = await post(answer('abcdefgh', { usefulness: 'not_useful', feedback: 'Clear <b>and</b> practical.' }));
  assert.deepEqual([comment.status, comment.body.emailSent], [200, true]);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to.email, 'jason.gomez@nhs.net');
  assert.equal(emails[0].subject, '[CAIP.app] Practice Website Inspector feedback - Not useful');
  assert.match(emails[0].text, /Practice: Orchard Surgery\nODS code: C12345\n[\s\S]*Feedback:\nClear <b>and<\/b> practical\./);
  assert.match(emails[0].html, /Clear &lt;b&gt;and&lt;\/b&gt; practical\./);

  // The same answer again, and then a rating without its comment.
  for (const extra of [{ feedback: 'Clear <b>and</b> practical.' }, {}]) {
    assert.equal((await post(answer('abcdefgh', extra))).body.emailSent, false);
  }
  assert.equal(emails.length, 1);

  const { feedback, totals } = await figures();
  assert.equal(feedback.length, 1);
  assert.equal(feedback[0].comment, 'Clear <b>and</b> practical.');
  assert.equal(feedback[0].emailStatus, 'sent');
  assert.deepEqual([totals.useful, totals.notUseful], [1, 0]);
  const submitted = await rows("SELECT id, ods_code FROM app.inspector_events WHERE type = 'feedback_submitted'");
  assert.deepEqual(submitted, [{ id: 'feedback_feedback_abcdefgh', ods_code: 'C12345' }]);
});

test('the same comment sent twice at once is emailed once', async () => {
  const answers = await Promise.all([1, 2, 3].map(() => post(answer('together1', { feedback: 'Helpful priorities.' }))));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 200, 201]);
  assert.equal(answers.filter(({ body }) => body.emailSent).length, 1);
  assert.equal(emails.length, 1);
  assert.equal((await rows('SELECT id FROM app.inspector_feedback')).length, 1);
});

test('a comment whose email failed is kept, and sending it again works', async (t) => {
  t.mock.method(console, 'error', () => {});
  const comment = answer('retry0001', { usefulness: 'not_useful', feedback: 'Needs more explanation.' });
  sendFails = true;
  const first = await post(comment);
  assert.equal(first.status, 503);
  assert.deepEqual(first.body, {
    error: 'Your comment was saved, but its email notification could not be delivered. Please retry.',
    stored: true,
    retryable: true,
  });
  const read = async () => (await rows('SELECT email_status, email_error, emailed_at FROM app.inspector_feedback'))[0];
  assert.deepEqual(await read(), { email_status: 'failed', email_error: 'temporary provider failure', emailed_at: null });

  sendFails = false;
  const second = await post(comment);
  assert.deepEqual([second.status, second.body.emailSent], [200, true]);
  const sent = await read();
  assert.deepEqual([sent.email_status, sent.email_error], ['sent', null]);
  assert.ok(sent.emailed_at instanceof Date);

  assert.equal((await post(comment)).body.emailSent, false);
  assert.equal(emails.length, 2);
});

test('an email that could not be marked as sent is not sent again', async (t) => {
  t.mock.method(console, 'error', () => {});
  setDatabase({
    ...db,
    query: async (sql, params) => {
      if (sql.includes('emailed_at = CASE')) throw new Error('fetch failed');
      return db.query(sql, params);
    },
  });
  const comment = answer('marked001', { feedback: 'Helpful priorities.' });
  assert.equal((await post(comment)).body.emailSent, true);
  setDatabase(db);
  assert.equal((await post(comment)).body.emailSent, false);
  assert.equal(emails.length, 1);
});

test('one browser cannot change another one’s feedback', async () => {
  await post(answer('mine00001', { feedback: 'Mine.' }));
  const other = await post(answer('mine00001', { visitorId: 'visitor_somebody', usefulness: 'not_useful', feedback: 'Theirs.' }));
  assert.equal(other.status, 409);
  assert.equal(other.body.error, 'This feedback response belongs to another anonymous browser.');
  const { feedback } = await figures();
  assert.deepEqual([feedback[0].usefulness, feedback[0].comment, feedback[0].visitorId], ['useful', 'Mine.', 'visitor_abcdefgh']);
});

test('text Postgres would refuse is cleaned, and line breaks in a comment are kept', async () => {
  const comment = `First\r\nSecond\u0000\u0007 \ud83d${'x'.repeat(5_000)}`;
  assert.equal((await post(answer('cleaned01', { feedback: comment, practiceName: 'Orchard\u0000 Surgery' }))).status, 201);
  const [kept] = await rows('SELECT comment, practice_name FROM app.inspector_feedback');
  assert.ok(kept.comment.startsWith('First\nSecond \ufffdxxx'));
  assert.equal(kept.comment.length, 4_000);
  assert.equal(kept.practice_name, 'Orchard Surgery');
});

test('public writes must be JSON of a sensible size from our own pages', async (t) => {
  const event = { type: 'event', eventType: 'tool_opened', ...identity };
  assert.equal((await post(event, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post(event, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post(event, { 'sec-fetch-site': undefined, origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(event, { 'sec-fetch-site': undefined, origin: 'https://caip.app' })).status, 201);
  assert.equal((await post({ ...event, section: 'x'.repeat(25_000) })).status, 413);
  const unknown = await post({ ...event, type: 'other' });
  assert.deepEqual([unknown.status, unknown.body.error], [400, 'type must be event or feedback.']);
  assert.equal((await post(undefined)).status, 400);
  assert.equal((await visitor.call(handler, { method: 'DELETE' })).headers.allow, 'GET, POST');
  assert.equal((await rows('SELECT id FROM app.inspector_events')).length, 1);

  t.mock.method(console, 'error', () => {});
  setDatabase({ query: async () => { throw new Error('fetch failed'); } });
  const unavailable = await post(event);
  assert.deepEqual([unavailable.status, unavailable.body.error], [500, 'Practice Website Inspector analytics could not be recorded.']);
});

test('a network and a browser can only record so much, and comments are limited more tightly', async () => {
  const event = { type: 'event', eventType: 'tool_opened', ...identity };
  const useUp = (name) => db.query('UPDATE app.rate_limits SET count = 1000 WHERE key LIKE $1', [`inspector:${name}:%`]);
  await post(event);
  await useUp('browser');
  const browser = await post(event);
  assert.deepEqual([browser.status, browser.body.error], [429, 'Too many analytics requests. Please try again shortly.']);
  assert.ok(Number(browser.headers['retry-after']) > 9 * 60);
  const another = { ...event, visitorId: 'visitor_somebody' };
  assert.equal((await post(another)).status, 201);
  await useUp('visitor');
  assert.equal((await post(another)).status, 429);
  assert.equal(/10\.0\.0\.1/.test(JSON.stringify(await rows('SELECT key FROM app.rate_limits'))), false);

  await db.exec('TRUNCATE app.rate_limits');
  await post(answer('limit0001', { feedback: 'A short comment.' }));
  await useUp('comments');
  const comment = await post(answer('limit0002', { feedback: 'A short comment.' }));
  assert.deepEqual([comment.status, comment.body.error], [429, 'Too many written feedback requests. Please try again later.']);
  assert.ok(Number(comment.headers['retry-after']) > 0);
  assert.equal((await post(answer('limit0002'))).status, 201, 'a rating alone still counts');
});

test('only administrators can see the figures, including who verified a practice for themselves', async () => {
  await startSelfVerification(db, {
    id: 'sv-admin-1',
    submittedUrl: 'https://www.orchardsurgery.nhs.uk/',
    website: 'https://www.orchardsurgery.nhs.uk/',
    domain: 'orchardsurgery.nhs.uk',
    declaration: { practiceName: 'Orchard Surgery', odsCode: 'C82040' },
    automated: { state: 'unable', reason: 'There was not enough public evidence.' },
    ipAddress: '198.51.100.25',
    userAgent: 'Synthetic browser',
  });
  const signedOut = await visitor.call(handler);
  assert.equal(signedOut.status, 401);
  assert.equal(signedOut.body.selfVerifications, undefined);
  const person = await signedInBrowser(db, 'reader@nhs.net');
  assert.equal((await person.call(handler)).status, 403);

  const { selfVerifications: [{ createdAt, ...record }] } = await figures();
  assert.equal(typeof createdAt, 'string');
  assert.deepEqual(record, {
    id: 'sv-admin-1',
    declaredPracticeName: 'Orchard Surgery',
    declaredOdsCode: 'C82040',
    domain: 'orchardsurgery.nhs.uk',
    website: 'https://www.orchardsurgery.nhs.uk/',
    automatedState: 'unable',
    automatedReason: 'There was not enough public evidence.',
    ipAddress: '198.51.100.25',
    outcome: 'started',
    overallScore: null,
    fromAddress: 1,
    total: 1,
  });
});

test('a period that is not two real days is refused', async () => {
  const ask = (query) => admin.call(handler, { query });
  assert.equal((await ask({ from: '2026-12-01', to: '2026-12-31' })).status, 200);
  for (const from of ['yesterday', '2026-02-30', '2026-13-01', ['2026-12-01', '2026-12-02']]) {
    const { status, body } = await ask({ from });
    assert.deepEqual([status, body.error], [400, 'Choose a valid reporting period.']);
  }
});

test('what the inspector keeps is deleted when it says it will be', async () => {
  const kept = {
    inspector_locks: ['0 days', "(key, expires_at, owner) VALUES ($1, now() - $2::interval, 'one')"],
    inspector_reports: ['30 days', "(id, inspected_at, website, ratings) VALUES ($1, now() - $2::interval, 'https://examplepractice.nhs.uk/', '{}')"],
    inspector_self_verifications: ['180 days', "(id, created_at, outcome) VALUES ($1, now() - $2::interval, 'complete')"],
    inspector_events: ['400 days', "(id, created_at, type, visitor_id, session_id) VALUES ($1, now() - $2::interval, 'tool_opened', 'a', 'b')"],
    inspector_feedback: ['730 days', "(id, created_at, usefulness, visitor_id, session_id) VALUES ($1, now() - $2::interval, 'useful', 'a', 'b')"],
  };
  for (const [table, [age, values]] of Object.entries(kept)) {
    await db.exec(`TRUNCATE app.${table}`);
    await db.query(`INSERT INTO app.${table} ${values}`, ['old', `${age} 1 minute`]);
    await db.query(`INSERT INTO app.${table} ${values}`, ['new', `${age} -1 minute`]);
  }
  await tidyUp(db);
  for (const table of Object.keys(kept)) {
    assert.deepEqual((await db.query(`SELECT * FROM app.${table}`)).rows.map(({ id, key }) => id ?? key), ['new'], table);
  }
});

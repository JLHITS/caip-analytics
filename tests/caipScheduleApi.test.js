import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CODE_LIMITS, CONFIRM_LIMITS, MAX_PRACTICES_PER_EMAIL, createCaipScheduleHandler } from '../api/caip-schedule.js';
import { listActiveSubscriptions, listScheduledPractices } from '../api/_lib/caipScheduleStore.js';
import { tidyUp } from '../api/_lib/housekeeping.js';
import { clearAnalyses, statementsDuring, subscribe } from './helpers/analyses.js';
import { createBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const PRACTICE = { odsCode: 'A81002', practiceName: 'Queens Park Medical Centre' };

let db;
before(async () => { db = await createTestDatabase(); });
beforeEach(() => clearAnalyses(db));

/** The endpoint with email and the scheduler replaced, and what reached them. */
function start({ firstAnalysis = 'next-release', configured = true, send } = {}) {
  const sent = [];
  const welcomed = [];
  const handler = createCaipScheduleHandler({
    send: async (message) => { await send?.(message); sent.push(message); },
    emailConfigured: () => configured,
    scheduler: { welcomeSubscriber: async (subscriber) => { welcomed.push(subscriber); return firstAnalysis; } },
    appUrl: 'https://caip.app',
  });
  const post = (body, { browser = createBrowser(), ...options } = {}) => browser.call(handler, { method: 'POST', body, ...options });
  const get = (query) => createBrowser().call(handler, { query });
  const signUp = async (email, practice = PRACTICE) => {
    await aMinuteLater(email);
    const requested = await post({ action: 'request-code', email, ...practice });
    assert.equal(requested.status, 200, JSON.stringify(requested.body));
    return post({ action: 'confirm', email, odsCode: practice.odsCode, code: codeIn(sent.at(-1)) });
  };
  return { handler, post, get, signUp, sent, welcomed };
}

const codeIn = (message) => message.text.match(/^Your confirmation code: (\d{6})\n/)[1];
const notThis = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const aMinuteLater = (email) => db.query(
  "UPDATE app.analysis_subscriptions SET code_sent_at = code_sent_at - interval '61 seconds' WHERE email = $1", [email],
);
const held = async (email) => (await db.query('SELECT * FROM app.analysis_subscriptions WHERE email = $1', [email])).rows[0];

test('a code is emailed to an NHS address, and only its hash is kept', async () => {
  const h = start();
  const result = await h.post({ action: 'request-code', email: ' Jo.Bloggs@NHS.net ', odsCode: 'a81002', practiceName: 'Queens Park <b>Medical</b> Centre' });
  assert.deepEqual([result.status, result.body], [200, { ok: true, expiresInMinutes: 15 }]);
  assert.equal(result.headers['cache-control'], 'private, no-store');

  const [message] = h.sent;
  const code = codeIn(message);
  assert.equal(message.to, 'jo.bloggs@nhs.net');
  assert.equal(message.subject, 'Your CAIP confirmation code');
  assert.match(message.html, /Queens Park b Medical \/b Centre \(A81002\)/);
  assert.doesNotMatch(message.html, /<b>Medical/, 'markup in a name never reaches the email as markup');

  const row = await held('jo.bloggs@nhs.net');
  assert.deepEqual([row.status, row.ods_code, row.confirmed_at], ['pending', 'A81002', null]);
  assert.ok(!Object.values(row).includes(code));
  assert.deepEqual(await listScheduledPractices(db), [], 'nothing is set up until the code is entered');
});

test('only @nhs.net and nhs.uk addresses, and real practice and PCN codes, are accepted', async () => {
  const h = start();
  for (const email of ['jo@gmail.com', 'jo@nhs.uk.example.com', 'jo@nhs.scot', 'a@nhs.net,b@nhs.net', undefined]) {
    const result = await h.post({ action: 'request-code', email, ...PRACTICE });
    assert.deepEqual([result.status, result.body.error], [400, 'Enter an @nhs.net or nhs.uk email address.'], String(email));
  }
  for (const odsCode of ['U12345X', 'PCN-U', '', undefined]) {
    assert.equal((await h.post({ action: 'request-code', email: 'jo@nhs.net', odsCode })).status, 400);
  }
  assert.equal(h.sent.length, 0);
  assert.equal((await h.post({ action: 'request-code', email: 'jo@stoke.nhs.uk', ...PRACTICE })).status, 200);
  assert.equal((await h.post({ action: 'request-code', email: 'jo@nhs.net', odsCode: 'PCN-U00001', practiceName: 'Example PCN' })).status, 200);
});

test('the right code starts the monthly analysis, and a welcome follows', async () => {
  const h = start({ firstAnalysis: 'in-progress' });
  const result = await h.signUp('jo@nhs.net');
  assert.deepEqual(result.body, {
    ok: true, alreadyActive: false, joinedExisting: false, firstAnalysis: 'in-progress', practiceName: PRACTICE.practiceName,
  });
  const [subscription] = await listActiveSubscriptions(db, 'A81002');
  assert.equal(subscription.email, 'jo@nhs.net');
  assert.deepEqual(h.welcomed, [{ odsCode: 'A81002', subscriptionId: subscription.id }]);

  const welcome = h.sent.at(-1);
  assert.match(welcome.subject, /Monthly CAIP Analysis set up for Queens Park Medical Centre \(A81002\)/);
  assert.match(welcome.text, /being prepared now/);
  assert.ok(welcome.text.includes(`/api/caip-schedule?unsubscribe=${subscription.unsubscribeToken}`));
  assert.equal((await held('jo@nhs.net')).code_hash, null);
  assert.equal((await h.post({ action: 'confirm', email: 'jo@nhs.net', ...PRACTICE, code: codeIn(h.sent[0]) })).body.reason, 'no-code', 'a code works once');
});

test('a second person joins the same analysis, and signing up again changes nothing', async () => {
  const h = start();
  await h.signUp('jo@nhs.net');
  const second = await h.signUp('sam@nhs.net');
  assert.deepEqual([second.body.joinedExisting, second.body.alreadyActive], [true, false]);
  assert.match(h.sent.at(-1).text, /already had a monthly analysis set up/);
  assert.equal((await listScheduledPractices(db)).length, 1);

  const before = await held('jo@nhs.net');
  const emails = h.sent.length;
  const again = await h.signUp('jo@nhs.net', { odsCode: 'A81002', practiceName: 'Another name' });
  assert.deepEqual([again.body.alreadyActive, again.body.practiceName], [true, PRACTICE.practiceName]);
  assert.equal(h.sent.length, emails + 1, 'a code, but not another welcome');
  const after = await held('jo@nhs.net');
  assert.deepEqual([after.confirmed_at, after.unsubscribe_token], [before.confirmed_at, before.unsubscribe_token]);
  assert.equal((await listActiveSubscriptions(db)).length, 2);
});

test('someone who asks for a code but never enters it carries on as they were', async () => {
  const h = start();
  await h.signUp('jo@nhs.net');
  await aMinuteLater('jo@nhs.net');
  await h.post({ action: 'request-code', email: 'jo@nhs.net', ...PRACTICE });
  assert.equal((await listActiveSubscriptions(db, 'A81002')).length, 1);
});

test('five wrong guesses lock a code, even if they arrive together', async () => {
  const h = start();
  await h.post({ action: 'request-code', email: 'jo@nhs.net', ...PRACTICE });
  const code = codeIn(h.sent[0]);
  const guess = (digits) => h.post({ action: 'confirm', email: 'jo@nhs.net', ...PRACTICE, code: digits });
  for (let attempt = 1; attempt <= 4; attempt += 1) assert.equal((await guess(notThis(code))).body.reason, 'invalid');
  assert.deepEqual((await guess(notThis(code))).body, { error: 'Too many incorrect attempts. Request a new code.', reason: 'locked' });
  assert.equal((await guess(code)).body.reason, 'locked', 'the right one is too late');

  await aMinuteLater('jo@nhs.net');
  await h.post({ action: 'request-code', email: 'jo@nhs.net', ...PRACTICE });
  const fresh = codeIn(h.sent[1]);
  await Promise.all(Array.from({ length: 9 }, () => guess(notThis(fresh))));
  assert.equal((await guess(fresh)).body.reason, 'locked');
  assert.deepEqual(await listActiveSubscriptions(db), []);
  assert.equal((await guess('12345')).status, 400, 'five digits are not a guess');
});

test('a code lasts 15 minutes, and another can be had after one', async () => {
  const h = start();
  await h.post({ action: 'request-code', email: 'jo@nhs.net', ...PRACTICE });
  const tooSoon = await h.post({ action: 'request-code', email: 'jo@nhs.net', ...PRACTICE });
  assert.equal(tooSoon.status, 429);
  assert.match(tooSoon.body.error, /less than a minute ago/);
  assert.equal(h.sent.length, 1);

  await db.query("UPDATE app.analysis_subscriptions SET code_sent_at = now() - interval '16 minutes'");
  const late = await h.post({ action: 'confirm', email: 'jo@nhs.net', ...PRACTICE, code: codeIn(h.sent[0]) });
  assert.deepEqual([late.status, late.body.reason], [400, 'expired']);
});

test('codes are limited for each address and network, and no address is kept in the counts', async () => {
  const h = start();
  const [forAddress, forNetwork] = CODE_LIMITS('', '');
  const ask = (email, address) => h.post({ action: 'request-code', email, ...PRACTICE }, { browser: createBrowser({ address }) });
  for (let index = 0; index < forAddress.limit; index += 1) {
    await aMinuteLater('jo@nhs.net');
    assert.equal((await ask('jo@nhs.net', `192.0.2.${index}`)).status, 200);
  }
  assert.equal((await ask('jo@nhs.net', '192.0.2.99')).status, 429);

  for (let index = 0; index < forNetwork.limit; index += 1) assert.equal((await ask(`person.${index}@nhs.net`, '198.51.100.7')).status, 200);
  assert.equal((await ask('one.more@nhs.net', '198.51.100.7')).status, 429);
  assert.equal((await ask('one.more@nhs.net', '198.51.100.8')).status, 200);

  const [guesses] = CONFIRM_LIMITS('');
  const browser = createBrowser({ address: '203.0.113.5' });
  const guess = () => h.post({ action: 'confirm', email: 'nobody@nhs.net', ...PRACTICE, code: '123456' }, { browser });
  for (let index = 0; index < guesses.limit; index += 1) assert.equal((await guess()).status, 400);
  assert.equal((await guess()).status, 429);

  const { rows } = await db.query('SELECT key FROM app.rate_limits');
  assert.doesNotMatch(JSON.stringify(rows), /@|192\.0|198\.51|203\.0/);
});

test('one address can follow a limited number of practices', async () => {
  const h = start();
  for (let index = 0; index < MAX_PRACTICES_PER_EMAIL; index += 1) await subscribe(db, 'pcn@nhs.net', `B${10000 + index}`);
  const refused = await h.post({ action: 'request-code', email: 'pcn@nhs.net', ...PRACTICE });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /up to 20 practices/);
  assert.equal((await h.post({ action: 'request-code', email: 'pcn@nhs.net', odsCode: 'B10000' })).status, 200, 'one of those is not one more');
});

test('opening an unsubscribe link only asks; the button, or the mail client’s own, stops the emails', async () => {
  const h = start();
  await h.signUp('jo@nhs.net');
  await h.signUp('sam@nhs.net');
  const [jo, sam] = await listActiveSubscriptions(db, 'A81002');

  const opened = await h.get({ unsubscribe: jo.unsubscribeToken });
  assert.deepEqual([opened.status, opened.headers.location], [302, `https://caip.app/?caipUnsubscribe=${jo.unsubscribeToken}`]);
  assert.equal((await listActiveSubscriptions(db)).length, 2, 'mail filters open links, so that does nothing by itself');

  const pressed = await h.post({ action: 'unsubscribe', token: jo.unsubscribeToken });
  assert.deepEqual(pressed.body, { ok: true, practiceName: PRACTICE.practiceName });
  assert.deepEqual((await listActiveSubscriptions(db)).map(({ email }) => email), ['sam@nhs.net']);

  // What a mail client sends (RFC 8058): another site, and a form rather than JSON.
  const oneClick = await h.post('List-Unsubscribe=One-Click', {
    query: { unsubscribe: sam.unsubscribeToken },
    headers: { 'sec-fetch-site': 'cross-site', 'content-type': 'application/x-www-form-urlencoded' },
  });
  assert.equal(oneClick.status, 200);
  assert.deepEqual(await listScheduledPractices(db), []);
  assert.equal((await h.get({ odsCode: 'A81002' })).body.scheduled, false);

  assert.equal((await h.post({ action: 'unsubscribe', token: jo.unsubscribeToken })).status, 200, 'pressing it twice is not an error');
  for (const token of ['f'.repeat(48), "' OR 1=1", undefined]) {
    assert.equal((await h.post({ action: 'unsubscribe', token })).status, 404);
  }
  const back = await h.signUp('jo@nhs.net');
  assert.equal(back.body.alreadyActive, false);
  assert.equal((await held('jo@nhs.net')).unsubscribe_token, jo.unsubscribeToken, 'the links in earlier emails still work');
});

test('whether a practice has a monthly analysis is public, answered from the cache, and names nobody', async () => {
  const h = start();
  assert.equal((await h.get({ odsCode: 'A81002' })).body.scheduled, false);
  await h.signUp('jo@nhs.net');
  assert.equal(await statementsDuring(db, async () => {
    const { status, body } = await h.get({ odsCode: 'a81002' });
    assert.deepEqual([status, body], [200, { odsCode: 'A81002', scheduled: true, currentRun: null }]);
  }), 0);
  assert.equal((await h.get({ odsCode: 'nope' })).status, 400);
});

test('an address that never confirmed is forgotten after a week', async () => {
  const h = start();
  await h.signUp('jo@nhs.net');
  await h.signUp('sam@nhs.net');
  const { unsubscribe_token: token } = await held('sam@nhs.net');
  await h.post({ action: 'unsubscribe', token });
  await h.post({ action: 'request-code', email: 'sam@nhs.net', ...PRACTICE });
  await h.post({ action: 'request-code', email: 'pat@nhs.net', ...PRACTICE });
  await tidyUp(db);
  assert.ok(await held('pat@nhs.net'));
  await db.query("UPDATE app.analysis_subscriptions SET code_sent_at = now() - interval '8 days'");
  await tidyUp(db);
  assert.equal(await held('pat@nhs.net'), undefined);
  assert.ok(await held('jo@nhs.net'));
  assert.ok(await held('sam@nhs.net'), 'the links in the emails Sam has had still work');
});

test('requests from other sites, unknown ones and a missing email provider are refused', async (t) => {
  const h = start();
  const request = { action: 'request-code', email: 'jo@nhs.net', ...PRACTICE };
  assert.equal((await h.post(request, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await h.post({ action: 'toString' })).status, 400);
  assert.equal((await h.post(undefined)).status, 400);
  assert.equal((await createBrowser().call(h.handler, { method: 'DELETE' })).status, 405);

  t.mock.method(console, 'error', () => {});
  const unset = start({ configured: false });
  assert.equal((await unset.post(request)).status, 503);
  await subscribe(db, 'jo@nhs.net', 'A81002');
  const { unsubscribe_token: token } = await held('jo@nhs.net');
  assert.equal((await unset.post({ action: 'unsubscribe', token })).status, 200, 'leaving needs no email');
});

test('if the welcome or the first analysis fails, the person is still signed up', async (t) => {
  t.mock.method(console, 'error', () => {});
  const h = start({ send: async ({ subject }) => { if (subject.startsWith('Monthly')) throw new Error('jo@nhs.net is blocked'); } });
  const result = await h.signUp('jo@nhs.net');
  assert.deepEqual([result.status, result.body.firstAnalysis], [200, 'next-release']);
  assert.equal((await listActiveSubscriptions(db)).length, 1);
  assert.ok(console.error.mock.calls.every(({ arguments: words }) => !words.join(' ').includes('jo@nhs.net')));

  const broken = start({ send: async () => { throw Object.assign(new Error('sam@nhs.net is blocked'), { status: 422 }); } });
  const failed = await broken.post({ action: 'request-code', email: 'sam@nhs.net', ...PRACTICE });
  assert.deepEqual([failed.status, failed.body.error], [502, 'Something went wrong. Please try again shortly.']);
  assert.ok(console.error.mock.calls.every(({ arguments: words }) => !words.join(' ').includes('sam@nhs.net')));
});

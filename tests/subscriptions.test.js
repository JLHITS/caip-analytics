import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createSubscribeHandler } from '../api/subscribe.js';
import subscriptionsList from '../api/subscriptions-list.js';
import unsubscribe from '../api/unsubscribe.js';
import verify from '../api/verify.js';
import { NHS_EMAIL_ERROR } from '../api/_lib/nhsEmail.js';
import { confirmEveryone, diagnose } from '../scripts/manage-subscribers.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const admin = await signedInBrowser(db, 'admin@nhs.net', 'admin');
const sent = [];
const subscribe = createSubscribeHandler({ send: async (message) => { sent.push(message); } });
const REQUEST = { email: 'pat@stoke.nhs.uk', odsCode: 'a12345', practiceName: 'Elm Surgery', signupSource: 'home', consent: true };

const ask = (body, browser = createBrowser()) => browser.call(subscribe, { method: 'POST', body: { ...REQUEST, ...body } });
const tokenIn = (message) => new URL(message.text.match(/https:\S+verify=\S+/)[0]).searchParams.get('verify');
const openLink = async (token) => (await createBrowser().call(verify, { query: { token } })).headers.location;
const leave = (token) => createBrowser().call(unsubscribe, { method: 'POST', body: { token } });
const held = async (email = REQUEST.email) => (await db.query('SELECT * FROM app.email_subscribers WHERE email = $1', [email])).rows[0];

beforeEach(async () => {
  sent.length = 0;
  await db.query('DELETE FROM app.email_subscribers');
  await db.query('DELETE FROM app.rate_limits');
});

test('someone signs up, confirms their address, and can leave', async () => {
  const answer = await ask({ email: ' Pat@Stoke.NHS.uk ' });
  assert.deepEqual([answer.status, answer.body], [200, { ok: true }]);
  assert.equal(sent[0].to, 'pat@stoke.nhs.uk');
  assert.match(sent[0].html, /Elm Surgery \(A12345\)/);
  let person = await held();
  assert.deepEqual(
    [person.status, person.ods_code, person.practice_name, person.signup_source, person.verified_at],
    ['pending', 'A12345', 'Elm Surgery', 'home', null],
  );

  const token = tokenIn(sent[0]);
  assert.equal(await openLink(token), 'https://caip.app/?verifyResult=success');
  person = await held();
  assert.equal(person.status, 'active');
  assert.ok(person.verified_at);
  assert.equal(await openLink(token), 'https://caip.app/?verifyResult=invalid', 'the link works once');

  const [unsubscribeToken] = person.unsubscribe_tokens;
  const opened = await createBrowser().call(unsubscribe, { query: { token: unsubscribeToken } });
  assert.equal(opened.headers.location, `https://caip.app/?unsubscribe=${unsubscribeToken}`);
  assert.equal((await held()).status, 'active', 'opening the link changes nothing');
  assert.deepEqual((await leave(unsubscribeToken)).body, { ok: true });
  person = await held();
  assert.deepEqual([person.status, person.ods_code, person.practice_name], ['unsubscribed', null, null]);
  assert.ok(person.unsubscribed_at);
});

test('an inbox’s own unsubscribe button works', async () => {
  await ask({});
  await openLink(tokenIn(sent[0]));
  const { unsubscribe_tokens: [token] } = await held();
  const answer = await createBrowser().call(unsubscribe, {
    method: 'POST', query: { token }, body: { 'List-Unsubscribe': 'One-Click' }, headers: { 'sec-fetch-site': 'cross-site' },
  });
  assert.equal(answer.status, 200);
  assert.equal((await held()).status, 'unsubscribed');
});

test('signing up again changes the practice, and only the newest link works', async () => {
  await ask({});
  await ask({ odsCode: 'B54321', practiceName: '' });
  const [first, second] = sent.map(tokenIn);
  assert.equal(await openLink(first), 'https://caip.app/?verifyResult=invalid');
  await openLink(second);
  let person = await held();
  assert.deepEqual([person.status, person.ods_code, person.practice_name], ['active', 'B54321', null], 'the old practice’s name is not kept');
  const verifiedAt = person.verified_at;

  await ask({ odsCode: 'B54321', practiceName: 'Oak Practice' });
  await ask({ odsCode: 'B54321', practiceName: '' });
  person = await held();
  assert.deepEqual([person.status, person.practice_name], ['active', 'Oak Practice'], 'still subscribed meanwhile');
  assert.match(await openLink(tokenIn(sent.at(-1))), /success/);
  assert.deepEqual((await held()).verified_at, verifiedAt);

  const links = person.unsubscribe_tokens;
  await leave(links[0]);
  await ask({});
  person = await held();
  assert.equal(person.status, 'pending', 'someone who left has to confirm again');
  assert.deepEqual(person.unsubscribe_tokens, links, 'links in old emails keep working');
});

test('what people are told does not give away who is subscribed', async () => {
  const first = await ask({});
  await openLink(tokenIn(sent[0]));
  const again = await ask({});
  assert.deepEqual(again.body, first.body);
});

test('a sign-up must be from an NHS address, with consent and a practice', async () => {
  const problem = async (body) => { const answer = await ask(body); return [answer.status, answer.body.error]; };
  for (const email of ['pat@gmail.com', 'pat@nhs.net.example.com', 'nhs.net', '', undefined]) {
    assert.deepEqual(await problem({ email }), [400, NHS_EMAIL_ERROR]);
  }
  assert.deepEqual(await problem({ consent: false }), [400, 'Consent is required to subscribe.']);
  for (const odsCode of ['', undefined, '<b>', 'A'.repeat(21)]) {
    assert.deepEqual(await problem({ odsCode }), [400, 'A valid practice ODS code is required.']);
  }
  assert.equal((await createBrowser().call(subscribe)).status, 405);
  const elsewhere = await createBrowser().call(subscribe, { method: 'POST', body: REQUEST, headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(elsewhere.status, 403);
  assert.equal(await held(), undefined);
  assert.equal(sent.length, 0);
});

test('a practice name cannot put anything in the email but words', async () => {
  await ask({ practiceName: '<img src=x onerror=alert(1)>' });
  assert.ok(!sent[0].html.includes('<img src=x'));
  assert.match(sent[0].html, /&lt;img src=x/);
});

test('an inbox cannot be filled, and one place cannot sign up endless addresses', async () => {
  for (let index = 0; index < 5; index += 1) assert.equal((await ask({}, createBrowser({ address: `10.0.1.${index}` }))).status, 200);
  const sixth = await ask({});
  assert.equal(sixth.status, 429);
  assert.match(sixth.body.error, /^Too many requests\. Please try again in (\d+ minutes?|1 hour)\.$/);
  const browser = createBrowser({ address: '10.0.2.1' });
  const answers = [];
  for (let index = 0; index < 61; index += 1) answers.push((await ask({ email: `person${index}@nhs.net` }, browser)).status);
  assert.deepEqual([answers.filter((status) => status === 200).length, answers.at(-1)], [60, 429]);
});

test('unknown links are refused', async () => {
  for (const token of [undefined, 'unknown', ['a', 'b']]) assert.equal(await openLink(token), 'https://caip.app/?verifyResult=invalid');
  assert.equal((await createBrowser().call(unsubscribe)).headers.location, 'https://caip.app/?unsubscribeResult=invalid');
  assert.deepEqual([(await leave('')).status, (await leave('unknown')).status], [400, 404]);
});

test('administrators see who has signed up and the emails sent to them', async () => {
  await ask({});
  await openLink(tokenIn(sent[0]));
  await ask({ email: 'sam@nhs.net' });
  await ask({ email: 'kim@nhs.net' });
  await openLink(tokenIn(sent[2]));
  await leave((await held('kim@nhs.net')).unsubscribe_tokens[0]);
  await db.query(`
    INSERT INTO app.email_dispatches (type, sent_by, detail, targeted, sent, failed, finished_at)
    VALUES ('monthly-update', 'admin@nhs.net', '{"month": "October 2026"}', 3, 2, 1, now())
  `);
  const { status, body } = await admin.call(subscriptionsList);
  assert.equal(status, 200);
  assert.deepEqual(body.totals, { verified: 1, pending: 1, unsubscribed: 1, withPractice: 1 });
  assert.deepEqual(body.subscribers.map((person) => [person.email, person.status]), [
    ['kim@nhs.net', 'unsubscribed'], ['sam@nhs.net', 'pending'], ['pat@stoke.nhs.uk', 'active'],
  ]);
  const pat = body.subscribers.at(-1);
  assert.deepEqual([pat.odsCode, pat.practiceName, pat.signupSource], ['A12345', 'Elm Surgery', 'home']);
  assert.ok(pat.verifiedAt);
  assert.ok(!JSON.stringify(body).includes((await held()).unsubscribe_tokens[0]), 'no links are given out');
  assert.deepEqual([body.dispatches[0].detail.month, body.dispatches[0].sent, body.dispatches[0].failed], ['October 2026', 2, 1]);

  const person = await signedInBrowser(db, 'person@nhs.net');
  assert.equal((await person.call(subscriptionsList)).status, 403);
  assert.equal((await createBrowser().call(subscriptionsList)).status, 401);
});

test('the maintenance script lists people before it changes anything', async () => {
  await db.query(`
    INSERT INTO app.email_subscribers (email, status, ods_code, practice_name, unsubscribe_tokens, unsubscribed_at, verified_at, verification_token)
    VALUES ('pat@nhs.net', 'active', 'A12345', 'A12345', '{a}', NULL, now(), NULL), ('sam@nhs.net', 'pending', 'B54321', 'Oak', '{b}', NULL, NULL, 'token'),
      ('kim@nhs.net', 'unsubscribed', NULL, NULL, '{c}', '2026-05-01T09:00:00Z', '2026-04-01T09:00:00Z', NULL)
  `);
  const lines = [];
  const log = (line) => { lines.push(line); };
  await diagnose(db, log);
  assert.deepEqual(lines, [
    '3 people: 1 confirmed, 1 waiting to confirm, 1 unsubscribed.',
    '\n1 confirmed with a practice code but no practice name, which is looked up when an email is sent:', '  - pat@nhs.net [A12345]',
    '\n1 waiting to confirm:', '  - sam@nhs.net [B54321]',
  ]);

  lines.length = 0;
  await confirmEveryone(db, 'approve-pending', { log });
  await confirmEveryone(db, 'reactivate-unsubscribed', { log });
  assert.ok(lines.includes('  - kim@nhs.net [no practice] unsubscribed on 2026-05-01'));
  assert.deepEqual([(await held('sam@nhs.net')).status, (await held('kim@nhs.net')).status], ['pending', 'unsubscribed']);

  await confirmEveryone(db, 'approve-pending', { apply: true, log });
  const sam = await held('sam@nhs.net');
  assert.deepEqual([sam.status, sam.verification_token, Boolean(sam.verified_at)], ['active', null, true]);
  assert.equal((await held('kim@nhs.net')).status, 'unsubscribed');
  await confirmEveryone(db, 'reactivate-unsubscribed', { apply: true, log });
  const kim = await held('kim@nhs.net');
  assert.deepEqual([kim.status, kim.verified_at], ['active', new Date('2026-04-01T09:00:00Z')]);
  const { rows } = await db.query('SELECT actor_email, action, target FROM app.audit_log ORDER BY id DESC LIMIT 2');
  assert.deepEqual(rows, [
    { actor_email: 'system', action: 'Brought back people who had unsubscribed', target: '1 person' },
    { actor_email: 'system', action: 'Confirmed subscribers who were waiting', target: '1 person' },
  ]);
});

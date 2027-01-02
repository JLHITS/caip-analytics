import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import preview from '../api/preview-monthly-update.js';
import { createMonthlyUpdateHandler } from '../api/send-monthly-update.js';
import { createNotificationsHandler } from '../api/send-notifications.js';
import { createTestEmailHandler } from '../api/send-test-email.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const admin = await signedInBrowser(db, 'admin@nhs.net', 'admin');
const MONTH = 'October 2026';

/** A pretend email provider that refuses the addresses in `refuses`. */
function provider({ refuses = [], before = () => {} } = {}) {
  const messages = [];
  return {
    messages,
    to: () => messages.map(({ to }) => to),
    sendAll: async (people, write) => {
      const failures = [];
      for (const person of people) {
        await before(person);
        if (refuses.includes(person.email)) failures.push({ email: person.email, error: 'refused' });
        else messages.push(write(person));
      }
      return { sent: people.length - failures.length, failed: failures.length, failures };
    },
  };
}

const post = (handler, body, browser = admin) => browser.call(handler, { method: 'POST', body });
const sendMonthly = (mail, body = {}, { analysis = [], ...more } = {}) => post(
  createMonthlyUpdateHandler({ analysisSubscriptions: async () => analysis, sendAll: mail.sendAll, pause: 0, ...more }),
  { month: MONTH, ...body },
);

let added = 0;
async function addSubscriber(name, { status = 'active', odsCode = null, practiceName = null, legacy = {} } = {}) {
  added += 1;
  await db.query(`
    INSERT INTO app.email_subscribers (email, status, ods_code, practice_name, unsubscribe_tokens, legacy, created_at)
    VALUES ($1, $2, $3, $4, ARRAY[$5], $6::jsonb, to_timestamp($7))
  `, [`${name}@nhs.net`, status, odsCode, practiceName, `token-${name}`, JSON.stringify(legacy), added]);
}
const dispatches = async () => (await db.query('SELECT * FROM app.email_dispatches ORDER BY started_at, id')).rows;

beforeEach(async () => {
  for (const table of ['email_deliveries', 'email_dispatches', 'email_subscribers', 'news', 'audit_log']) await db.query(`DELETE FROM app.${table}`);
});

test('the monthly update opens each person’s own practice and carries the news', async () => {
  await addSubscriber('pat', { odsCode: 'A12345', practiceName: 'Elm Surgery' });
  await addSubscriber('sam');
  await addSubscriber('waiting', { status: 'pending' });
  await addSubscriber('left', { status: 'unsubscribed' });
  await db.query("INSERT INTO app.news (headline, body) VALUES ('New on CAIP', 'Details'); ");
  const mail = provider();
  const { status, body } = await sendMonthly(mail);
  assert.equal(status, 200);
  assert.deepEqual(
    [body.targeted, body.sent, body.failed, body.remaining, body.genericVariants, body.skippedForAnalysis, body.alreadySent, body.newsItemsIncluded],
    [2, 2, 0, 0, 1, 0, 0, 1],
  );
  assert.deepEqual(mail.to(), ['pat@nhs.net', 'sam@nhs.net']);
  const [pat, sam] = mail.messages;
  assert.match(pat.html, /Elm Surgery/);
  assert.match(pat.html, /practice=A12345/);
  assert.match(pat.html, /New on CAIP/);
  assert.ok(!sam.html.includes('practice='));
  assert.equal(pat.headers['List-Unsubscribe'], '<https://caip.app/api/unsubscribe?token=token-pat>');
  assert.match(pat.html, /unsubscribe=token-pat/);

  const [record] = await dispatches();
  assert.deepEqual(
    [record.type, record.mailing, record.sent_by, record.targeted, record.sent, record.failed, record.detail],
    ['monthly-update', `monthly-update:${MONTH}`, 'admin@nhs.net', 2, 2, 0, { month: MONTH, genericVariants: 1, newsItemsIncluded: 1 }],
  );
  assert.ok(record.finished_at);
  const { rows } = await db.query('SELECT action, target FROM app.audit_log');
  assert.deepEqual(rows, [{ action: 'Sent the monthly update', target: MONTH }]);
});

test('people who get the CAIP Analysis for the same practice are left out', async () => {
  await addSubscriber('pat', { odsCode: 'A12345' });
  await addSubscriber('sam', { odsCode: 'B54321' });
  const mail = provider();
  const analysis = [{ email: 'pat@nhs.net', odsCode: 'A12345' }, { email: 'sam@nhs.net', odsCode: 'A12345' }];
  const dry = await sendMonthly(mail, { dryRun: true }, { analysis });
  assert.deepEqual(dry.body, { dryRun: true, targeted: 1, alreadySent: 0, genericVariants: 0, skippedForAnalysis: 1 });
  assert.equal((await dispatches()).length, 0);
  assert.equal((await sendMonthly(mail, {}, { analysis })).body.skippedForAnalysis, 1);
  assert.deepEqual(mail.to(), ['sam@nhs.net']);
});

test('sending a month again reaches only people who were missed or have joined since', async () => {
  await addSubscriber('pat');
  await addSubscriber('sam');
  const first = provider({ refuses: ['sam@nhs.net'] });
  const answer = await sendMonthly(first);
  assert.deepEqual([answer.body.sent, answer.body.failed, answer.body.failures], [1, 1, [{ email: 'sam@nhs.net', error: 'refused' }]]);
  await addSubscriber('new');

  const second = provider();
  const dry = await sendMonthly(second, { dryRun: true });
  assert.deepEqual([dry.body.targeted, dry.body.alreadySent], [2, 1]);
  assert.deepEqual([(await sendMonthly(second)).body.sent, second.to()], [2, ['sam@nhs.net', 'new@nhs.net']]);

  const third = provider();
  const nobody = await sendMonthly(third);
  assert.deepEqual([nobody.status, nobody.body.targeted, nobody.body.alreadySent, third.messages.length], [200, 0, 3, 0]);
  assert.deepEqual((await dispatches()).map(({ targeted, sent, failed }) => [targeted, sent, failed]), [[2, 1, 1], [2, 2, 0]]);

  await sendMonthly(third, { month: 'November 2026' });
  assert.equal(third.messages.length, 3, 'the next month goes to everybody');
});

test('two presses at once send one email each', async () => {
  for (let index = 0; index < 25; index += 1) await addSubscriber(`person${index}`);
  const mail = provider({ before: () => new Promise((resolve) => { setTimeout(resolve, 1); }) });
  const answers = await Promise.all([sendMonthly(mail), sendMonthly(mail)]);
  assert.ok(answers.every(({ status }) => status === 200 || status === 409));
  assert.equal(mail.messages.length, 25);
  assert.equal(new Set(mail.to()).size, 25);
});

test('someone who unsubscribes while it is going out is not sent it', async () => {
  for (let index = 0; index < 12; index += 1) await addSubscriber(`person${index}`);
  const mail = provider({
    before: async ({ email }) => {
      if (email === 'person0@nhs.net') await db.query("UPDATE app.email_subscribers SET status = 'unsubscribed' WHERE email = 'person11@nhs.net'");
    },
  });
  const { body } = await sendMonthly(mail);
  assert.deepEqual([body.sent, body.remaining], [11, 0]);
  assert.ok(!mail.to().includes('person11@nhs.net'));
});

test('a long list stops before the server would, and carries on when sent again', async () => {
  for (let index = 0; index < 25; index += 1) await addSubscriber(`person${index}`);
  const mail = provider();
  const first = await sendMonthly(mail, {}, { longestRun: 0 });
  assert.deepEqual([first.body.targeted, first.body.sent, first.body.remaining], [25, 10, 15]);
  const second = await sendMonthly(mail);
  assert.deepEqual([second.body.targeted, second.body.sent, second.body.remaining, second.body.alreadySent], [15, 15, 0, 10]);
  assert.equal(new Set(mail.to()).size, 25);
});

test('a run that was cut off does not stop the next one, or send twice to whoever it may have reached', async () => {
  await addSubscriber('maybe');
  await addSubscriber('pat');
  const mailing = `monthly-update:${MONTH}`;
  await db.query(`
    INSERT INTO app.email_dispatches (id, mailing, type, sent_by, targeted, started_at)
    VALUES ('cut-off', $1, 'monthly-update', 'admin@nhs.net', 2, now())
  `, [mailing]);
  await db.query(`
    INSERT INTO app.email_deliveries (mailing, subscriber_id, status, dispatch_id)
    SELECT $1, id, CASE email WHEN 'maybe@nhs.net' THEN 'sending' ELSE 'waiting' END, 'cut-off' FROM app.email_subscribers
  `, [mailing]);
  const mail = provider();
  const busy = await sendMonthly(mail);
  assert.deepEqual([busy.status, mail.messages.length], [409, 0]);
  await db.query("UPDATE app.email_dispatches SET started_at = now() - interval '10 minutes'");
  assert.equal((await sendMonthly(mail)).body.sent, 1);
  assert.deepEqual(mail.to(), ['pat@nhs.net']);
});

test('a provider that breaks leaves a record, and nobody is sent it twice', async () => {
  for (let index = 0; index < 12; index += 1) await addSubscriber(`person${index}`);
  let calls = 0;
  const mail = provider();
  const broken = async (people, write) => {
    calls += 1;
    if (calls === 2) throw new Error('connection lost');
    return mail.sendAll(people, write);
  };
  const answer = await sendMonthly({ sendAll: broken });
  assert.equal(answer.status, 500);
  assert.match(answer.body.error, /safe to send it again/);
  const [record] = await dispatches();
  assert.deepEqual([record.sent, Boolean(record.finished_at)], [10, true]);
  assert.equal((await sendMonthly(mail)).body.targeted, 0, 'the two being sent it when it broke may have had it');
  assert.equal(mail.messages.length, 10);
});

test('the preview shows a sample practice with the real news', async () => {
  await db.query("INSERT INTO app.news (headline, body, active) VALUES ('Shown', 'Details', true), ('Hidden', 'Details', false)");
  const { status, body } = await post(preview, { month: MONTH });
  assert.equal(status, 200);
  assert.match(body.subject, /October 2026/);
  assert.match(body.html, /Riverside Medical Centre/);
  assert.match(body.html, /Shown/);
  assert.ok(!body.html.includes('Hidden'));
  assert.equal(body.newsItemsIncluded, 1);
});

test('the topic emails go to those who chose the topic on the first sign-up form', async () => {
  await addSubscriber('news', { legacy: { subscribedToNews: true } });
  await addSubscriber('data', { legacy: { subscribedToAllDataReleases: true } });
  await addSubscriber('practice', { odsCode: 'A12345', legacy: { wantsAIAnalysis: true } });
  await addSubscriber('second', { odsCode: 'B54321', legacy: { practices: ['B54321', 'A12345'] } });
  await addSubscriber('neither', { odsCode: 'C11111' });
  const mail = provider();
  const handler = createNotificationsHandler({ sendAll: mail.sendAll, pause: 0 });
  const sentBy = async (body) => {
    mail.messages.length = 0;
    const answer = await post(handler, body);
    assert.equal(answer.status, 200, answer.body.error);
    return mail.to();
  };
  const news = { type: 'news-blast', headline: 'Hello', body: 'Words' };
  assert.deepEqual((await post(handler, { ...news, dryRun: true })).body, { dryRun: true, targeted: 1, alreadySent: 0 });
  assert.deepEqual(await sentBy(news), ['news@nhs.net']);
  assert.deepEqual(await sentBy(news), [], 'the same words are not sent twice');
  assert.deepEqual(await sentBy({ ...news, body: 'Other words' }), ['news@nhs.net']);
  assert.deepEqual(await sentBy({ type: 'all-data', dataset: 'telephony', month: MONTH }), ['data@nhs.net']);
  assert.deepEqual(
    await sentBy({ type: 'data-release', dataset: 'telephony', month: MONTH, odsCode: 'a12345', practiceName: 'Elm Surgery' }),
    ['data@nhs.net', 'practice@nhs.net', 'second@nhs.net'],
  );
  assert.match(mail.messages[1].html, /Elm Surgery/);
  const record = (await dispatches()).at(-1);
  assert.deepEqual(record.detail, { dataset: 'telephony', month: MONTH, odsCode: 'A12345', practiceName: 'Elm Surgery' });
});

test('a test email goes to one address and nothing is recorded', async () => {
  const sent = [];
  const handler = createTestEmailHandler({ send: async (message) => { sent.push(message); } });
  await db.query("INSERT INTO app.news (headline, body) VALUES ('In the news', 'Details')");
  for (const [type, label] of [
    ['verification', 'Verification email'], ['monthly-update', 'Monthly update email'], ['practice-data', 'Practice data release email'],
    ['all-data', 'All-data digest email'], ['news-blast', 'News blast email'],
    ['sign-in-code', 'Sign-in code'], ['analysis-code', 'Confirmation code'],
  ]) {
    const { status, body } = await post(handler, { type, email: ' Me@Example.com', month: MONTH });
    assert.deepEqual([status, body], [200, { ok: true, email: 'me@example.com', type, label }]);
    assert.match(sent.at(-1).subject, /^\[TEST\] ./);
    assert.equal(sent.at(-1).to, 'me@example.com');
  }
  assert.match(sent[1].html, /In the news/);
  assert.match(sent[1].html, /October 2026/);
  assert.match(sent.at(-2).text, /^Your sign-in code: 123456\n[^]*In the news/);
  assert.match(sent.at(-1).text, /^Your confirmation code: 123456\n[^]*Riverside Medical Centre \(C84025\)[^]*In the news/);
  assert.equal((await dispatches()).length, 0);
  assert.equal((await post(handler, { type: 'verification', email: 'nope' })).body.error, 'Enter a valid email address for the test.');
  for (const type of ['other', undefined, 'constructor']) assert.equal((await post(handler, { type, email: 'me@example.com' })).status, 400);

  // A provider's own "not authorised" must not look like the administrator being signed out.
  const refused = createTestEmailHandler({ send: async () => { throw Object.assign(new Error('Resend send failed (401): bad key'), { status: 401 }); } });
  assert.equal((await post(refused, { type: 'verification', email: 'me@example.com' })).status, 502);
});

test('what is asked for is checked, and only administrators can ask', async () => {
  const mail = provider();
  const notifications = createNotificationsHandler({ sendAll: mail.sendAll });
  for (const month of ['Octember 2026', '2026-10', '', undefined, '<b>', 7]) {
    for (const answer of [await sendMonthly(mail, { month }), await post(preview, { month }), await post(notifications, { type: 'all-data', dataset: 'oc', month })]) {
      assert.deepEqual([answer.status, answer.body.error], [400, 'Choose a month, such as “October 2026”.']);
    }
  }
  const problem = async (body) => (await post(notifications, body)).body.error;
  assert.match(await problem({ type: 'constructor' }), /^type must be one of/);
  assert.match(await problem({ type: 'news-blast', headline: 'Only a headline' }), /headline and body are required/);
  assert.match(await problem({ type: 'all-data', dataset: 'other', month: MONTH }), /^dataset must be one of/);
  assert.match(await problem({ type: 'data-release', dataset: 'oc', month: MONTH }), /odsCode is required/);

  const person = await signedInBrowser(db, 'person@nhs.net');
  const handlers = [createMonthlyUpdateHandler(mail), notifications, preview, createTestEmailHandler({ send: mail.sendAll })];
  for (const handler of handlers) {
    for (const [browser, status] of [[createBrowser(), 401], [person, 403]]) assert.equal((await post(handler, { month: MONTH, type: 'verification', email: 'me@example.com' }, browser)).status, status);
    assert.equal((await admin.call(handler)).status, 405);
  }
  assert.equal(mail.messages.length, 0);
});

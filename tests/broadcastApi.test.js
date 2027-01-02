import { beforeEach, test } from 'node:test';
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import emailImage from '../api/email-image.js';
import emailLibrary from '../api/email-library.js';
import { createSendBroadcastHandler } from '../api/send-broadcast.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const admin = await signedInBrowser(db, 'admin@nhs.net', 'admin');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const EMAIL = { label: 'update', heading: 'Hello', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] } };
const ID = 'draft-0001';

const edit = (body, browser = admin) => browser.call(emailLibrary, { method: 'POST', body });
const view = async (name) => (await admin.call(emailLibrary, { query: { view: name } })).body[name];
const show = (id) => createBrowser().call(emailImage, { query: { id } });
const count = async (table) => (await db.query(`SELECT count(*) AS count FROM ${table}`)).rows[0].count;

async function addSubscribers(...names) {
  for (const name of names) {
    await db.query(
      "INSERT INTO app.email_subscribers (email, status, unsubscribe_tokens) VALUES ($1, 'active', ARRAY[$2])",
      [`${name}@nhs.net`, `token-${name}`],
    );
  }
}

/** The send route, with a pretend email provider that refuses the addresses in `refuses`. */
function sender({ refuses = [], ...over } = {}) {
  const messages = [];
  const tests = [];
  const handler = createSendBroadcastHandler({
    send: async (message) => { tests.push(message); },
    sendAll: async (people, write) => {
      const failures = people.filter(({ email }) => refuses.includes(email)).map(({ email }) => ({ email, error: 'refused' }));
      messages.push(...people.filter(({ email }) => !refuses.includes(email)).map(write));
      return { sent: people.length - failures.length, failed: failures.length, failures };
    },
    pause: 0,
    ...over,
  });
  return { messages, tests, post: (body, browser = admin) => browser.call(handler, { method: 'POST', body }) };
}

beforeEach(async () => {
  for (const table of ['email_deliveries', 'email_dispatches', 'email_subscribers', 'saved_emails', 'email_images', 'news', 'audit_log']) {
    await db.query(`DELETE FROM app.${table}`);
  }
  await addSubscribers('a', 'b');
});

test('the library and the send route are for administrators only', async () => {
  const person = await signedInBrowser(db, 'person@nhs.net');
  for (const [browser, status] of [[createBrowser(), 401], [person, 403]]) {
    assert.equal((await edit({ action: 'upload-image', data: PNG }, browser)).status, status);
    assert.equal((await sender().post({ dryRun: true }, browser)).status, status);
    assert.equal((await browser.call(emailLibrary, { query: { view: 'emails' } })).status, status);
  }
  assert.equal(await count('app.email_images'), 0);
});

test('an uploaded picture gets a lasting public address', async () => {
  const { body: { image } } = await edit({ action: 'upload-image', data: PNG, name: 'shot.png' });
  assert.match(image.src, /^\/api\/email-image\?id=[0-9a-f]{32}$/);
  assert.deepEqual([image.width, image.height, image.name], [1, 1, 'shot.png']);
  assert.equal((await edit({ action: 'upload-image', data: PNG })).body.image.id, image.id, 'the same picture is stored once');
  assert.equal(await count('app.email_images'), 1);

  const shown = await show(image.id);
  assert.equal(shown.headers['content-type'], 'image/png');
  assert.match(shown.headers['cache-control'], /immutable/);
  assert.equal(shown.body.toString('base64'), PNG);

  await edit({ action: 'hide-image', id: image.id });
  assert.deepEqual(await view('images'), []);
  assert.equal((await show(image.id)).status, 200, 'emails already sent still show it');
  await edit({ action: 'upload-image', data: PNG, name: 'again.png' });
  assert.deepEqual((await view('images')).map(({ name }) => name), ['again.png'], 'uploading it again brings it back');
  for (const id of ['../x', undefined, 'f'.repeat(32)]) assert.equal((await show(id)).status, 404);
  assert.equal((await edit({ action: 'hide-image', id: 'f'.repeat(32) })).status, 404);
});

test('only real, reasonably sized pictures are stored', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64');
  for (const data of [svg, 'not base64!', undefined]) assert.equal((await edit({ action: 'upload-image', data, name: 'x.png' })).status, 400);
  assert.equal((await edit({ action: 'upload-image', data: Buffer.alloc(900_001, 1).toString('base64') })).status, 413);
  const wide = Buffer.from(PNG, 'base64');
  wide.writeUInt32BE(4001, 16);
  assert.match((await edit({ action: 'upload-image', data: wide.toString('base64') })).body.error, /under 4000 pixels/);
  assert.equal(await count('app.email_images'), 0);
});

test('drafts can be saved, listed and deleted', async () => {
  await edit({ action: 'save-draft', id: ID, email: EMAIL });
  const saved = await edit({ action: 'save-draft', id: ID, email: { ...EMAIL, heading: 'Changed', extra: 'dropped' } });
  assert.equal(saved.body.id, ID);
  const [draft, ...others] = await view('emails');
  assert.equal(others.length, 0);
  assert.deepEqual([draft.status, draft.email.heading, draft.email.extra, draft.updatedBy], ['draft', 'Changed', undefined, 'admin@nhs.net']);
  assert.deepEqual(Object.keys(draft.email), ['label', 'heading', 'subject', 'previewText', 'doc'], 'fields stay in order, which is how the editor spots a change');
  await edit({ action: 'delete-draft', id: ID });
  assert.deepEqual(await view('emails'), []);
  const { rows } = await db.query('SELECT action, target, detail FROM app.audit_log');
  assert.deepEqual(rows, [{ action: 'Deleted a draft email', target: 'Changed', detail: { id: ID } }]);
  for (const id of ['short', undefined, 'no spaces here']) assert.equal((await edit({ action: 'save-draft', id, email: EMAIL })).status, 400);
  const long = { ...EMAIL, doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(200_001) }] }] } };
  assert.deepEqual((await edit({ action: 'save-draft', id: ID, email: long })).body, { error: 'This email is too long.' });
});

test('an email goes to every subscriber once, and stays as a record', async () => {
  await db.query("INSERT INTO app.email_subscribers (email, status, unsubscribe_tokens) VALUES ('c@nhs.net', 'pending', '{c}'), ('d@nhs.net', 'unsubscribed', '{d}')");
  const { messages, post } = sender();
  const first = await post({ id: ID, email: EMAIL });
  assert.deepEqual([first.status, first.body.sent, first.body.targeted, first.body.remaining], [200, 2, 2, 0]);
  assert.deepEqual(messages.map(({ to }) => to), ['a@nhs.net', 'b@nhs.net']);
  assert.match(messages[1].html, /unsubscribe=token-b/);
  assert.equal(messages[1].headers['List-Unsubscribe'], '<https://caip.app/api/unsubscribe?token=token-b>');
  assert.equal(messages[1].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  const again = await post({ id: ID, email: EMAIL });
  assert.deepEqual([again.status, again.body.error], [409, 'This email has already been sent.']);
  assert.equal(messages.length, 2);
  assert.equal((await edit({ action: 'save-draft', id: ID, email: EMAIL })).status, 409);
  assert.equal((await edit({ action: 'delete-draft', id: ID })).status, 409);

  const [record] = await view('emails');
  assert.deepEqual([record.status, record.sent, record.targeted, record.unsent], ['sent', 2, 2, 0]);
  assert.ok(record.sentAt);
  const { rows: [dispatch] } = await db.query('SELECT * FROM app.email_dispatches');
  assert.deepEqual(
    [dispatch.type, dispatch.mailing, dispatch.sent_by, dispatch.detail.heading, dispatch.targeted, dispatch.sent, dispatch.failed],
    ['custom-update', ID, 'admin@nhs.net', 'Hello', 2, 2, 0],
  );
  assert.ok(dispatch.finished_at);
  const { rows: [entry] } = await db.query('SELECT action, target FROM app.audit_log');
  assert.deepEqual(entry, { action: 'Emailed subscribers', target: 'Hello' });
});

test('a second press while the first is still sending does nothing', async () => {
  let finish;
  let started = 0;
  const { post } = sender({
    sendAll: () => new Promise((resolve) => { started += 1; finish = () => resolve({ sent: 2, failed: 0, failures: [] }); }),
  });
  const first = post({ id: ID, email: EMAIL });
  while (!finish) await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.equal((await view('emails'))[0].status, 'sending');
  for (const body of [{ id: ID, email: EMAIL }, { id: ID, resume: true }]) {
    const second = await post(body);
    assert.deepEqual([second.status, second.body.error], [409, 'This email is already being sent.']);
  }
  finish();
  assert.equal((await first).status, 200);
  assert.equal(started, 1);
});

test('if nobody got it, it can be sent again', async () => {
  const down = await sender({ refuses: ['a@nhs.net', 'b@nhs.net'] }).post({ id: ID, email: EMAIL });
  assert.deepEqual([down.body.sent, down.body.failed], [0, 2]);
  const [draft] = await view('emails');
  assert.deepEqual([draft.status, draft.sent, draft.targeted], ['draft', null, null]);

  const broken = await sender({ sendAll: async () => { throw new Error('no connection'); } }).post({ id: ID, email: EMAIL });
  assert.equal(broken.status, 500);
  assert.equal((await view('emails'))[0].status, 'sent', 'the people being sent it then may have had it');
});

test('if something fails before anything is sent, it is still a draft', async () => {
  const { messages, post } = sender();
  await db.query('ALTER TABLE app.email_dispatches RENAME TO away');
  assert.equal((await post({ id: ID, email: EMAIL })).status, 500);
  await db.query('ALTER TABLE app.away RENAME TO email_dispatches');
  assert.equal((await view('emails'))[0].status, 'draft');
  assert.equal((await post({ id: ID, email: { ...EMAIL, heading: 'Put right' } })).body.sent, 2);
  assert.match(messages[0].html, /Put right/);
});

test('whoever it did not reach can be sent the same email, and nobody else', async () => {
  const first = await sender({ refuses: ['b@nhs.net'] }).post({ id: ID, email: EMAIL });
  assert.deepEqual([first.body.sent, first.body.failed, first.body.failures], [1, 1, [{ email: 'b@nhs.net', error: 'refused' }]]);
  let [record] = await view('emails');
  assert.deepEqual([record.status, record.sent, record.targeted, record.unsent], ['sent', 1, 2, 1]);

  await addSubscribers('later');
  const { messages, post } = sender();
  const second = await post({ id: ID, resume: true });
  assert.deepEqual([second.status, second.body.targeted, second.body.sent], [200, 1, 1]);
  assert.deepEqual(messages.map(({ to }) => to), ['b@nhs.net']);
  [record] = await view('emails');
  assert.deepEqual([record.status, record.sent, record.targeted, record.unsent], ['sent', 2, 2, 0]);

  assert.deepEqual((await post({ id: ID, resume: true })).body, { error: 'There is nobody left to send this email to.' });
  for (const id of ['unknown-email', undefined]) assert.equal((await post({ id, resume: true })).status, 404);
  await edit({ action: 'save-draft', id: 'draft-0002', email: EMAIL });
  assert.equal((await post({ id: 'draft-0002', resume: true })).status, 404, 'a draft has not been sent to anybody');
});

test('a test goes to one address and is not recorded', async () => {
  const { messages, tests, post } = sender();
  const answer = await post({ testEmail: ' Me@Example.com', email: EMAIL });
  assert.deepEqual([answer.body.email, tests.length, messages.length], ['me@example.com', 1, 0]);
  assert.equal(await count('app.saved_emails') + await count('app.email_dispatches') + await count('app.email_deliveries'), 0);
  assert.equal((await post({ testEmail: 'nope', email: EMAIL })).status, 400);
  const refused = await sender({ send: async () => { throw new Error('Resend send failed (403): not allowed'); } }).post({ testEmail: 'me@example.com', email: EMAIL });
  assert.deepEqual([refused.status, refused.body.error], [502, 'The test email could not be sent. Resend send failed (403): not allowed']);
});

test('an unfinished email is refused with the reason', async () => {
  const { messages, post } = sender();
  const answer = await post({ id: ID, email: { ...EMAIL, heading: '' } });
  assert.deepEqual([answer.status, answer.body.error], [400, 'Add a headline.']);
  assert.equal((await post({ id: 'bad id', email: EMAIL })).body.error, 'Save this email before sending it.');
  assert.equal(messages.length, 0);
  assert.equal(await count('app.saved_emails'), 0);
  assert.deepEqual((await post({ dryRun: true })).body, { dryRun: true, targeted: 2 });
  await db.query('DELETE FROM app.email_subscribers');
  assert.equal((await post({ id: ID, email: EMAIL })).body.error, 'There are no verified subscribers to send this to.');
});

test('news comes from CAIP, not from the request, and has to exist', async () => {
  await db.query("INSERT INTO app.news (id, headline, body, active) VALUES ('n1', 'Published words', 'Details', false)");
  const newsItem = (newsId, more = {}) => ({ label: 'news', heading: 'News', doc: { type: 'doc', content: [{ type: 'newsItem', attrs: { newsId, ...more } }] } });
  const { messages, post } = sender({ refuses: ['b@nhs.net'] });
  assert.equal((await post({ id: ID, email: newsItem('n2') })).body.error, 'A news item in this email has been deleted. Remove it.');
  await post({ id: ID, email: newsItem('n1', { headline: 'Made-up words' }) });
  assert.match(messages[0].html, /Published words/);
  assert.ok(!messages[0].html.includes('Made-up words'));
  const { rows: [dispatch] } = await db.query('SELECT type, detail FROM app.email_dispatches');
  assert.deepEqual([dispatch.type, dispatch.detail.newsIds], ['news-digest', ['n1']]);

  await db.query('DELETE FROM app.news');
  const resumed = await post({ id: ID, resume: true });
  assert.deepEqual([resumed.status, resumed.body.error], [409, 'The news in this email has been deleted, so it can’t be sent to anyone else.']);
  assert.equal((await view('emails'))[0].status, 'sent');
});
